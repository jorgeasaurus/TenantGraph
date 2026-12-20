import { graphReadScopes } from '../auth/msal';

const TRUSTED_GRAPH_ORIGIN = 'https://graph.microsoft.com';
const MAX_TRANSIENT_RETRIES = 2;
const MAX_RETRY_DELAY_MS = 10_000;
const BASE_RETRY_DELAY_MS = 250;

export type GraphVersion = 'v1.0' | 'beta';
export type TokenProvider = (scopes?: string[]) => Promise<string>;

export type GraphPage<T> = {
  value?: T[];
  '@odata.nextLink'?: string;
};

export type GraphRequestOptions = {
  headers?: Record<string, string>;
  signal?: AbortSignal;
};

export type GraphClientOptions = {
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

export class GraphError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, message: string, code?: string) {
    super(message);
    this.name = 'GraphError';
    this.status = status;
    this.code = code;
  }
}

export type GraphClient = ReturnType<typeof createGraphClient>;

export function createGraphClient(getToken: TokenProvider, clientOptions: GraphClientOptions = {}) {
  const sleep = clientOptions.sleep ?? sleepWithAbort;

  async function request<T>(
    path: string,
    scopes = graphReadScopes,
    version: GraphVersion = 'v1.0',
    options: GraphRequestOptions = {},
  ): Promise<T> {
    const url = toGraphUrl(path, version);
    throwIfAborted(options.signal);
    const token = await getToken(scopes);

    for (let attempt = 0; ; attempt += 1) {
      throwIfAborted(options.signal);
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
          ...options.headers,
        },
        signal: options.signal,
      });

      if (response.ok) {
        return (await response.json()) as T;
      }

      if (isRetryableStatus(response.status) && attempt < MAX_TRANSIENT_RETRIES) {
        const delayMs = retryDelayMs(response.headers.get('retry-after'), attempt);
        void response.body?.cancel?.().catch(() => undefined);
        await sleep(delayMs, options.signal);
        continue;
      }

      throw await graphErrorFromResponse(response);
    }
  }

  return {
    get: request,
    getPage<T>(
      path: string,
      scopes = graphReadScopes,
      version: GraphVersion = 'v1.0',
      options: GraphRequestOptions = {},
    ): Promise<GraphPage<T>> {
      return request<GraphPage<T>>(path, scopes, version, options);
    },
    async getPaged<T>(
      path: string,
      scopes = graphReadScopes,
      version: GraphVersion = 'v1.0',
      maxPages = 2,
      options: GraphRequestOptions = {},
    ): Promise<T[]> {
      const values: T[] = [];
      let next: string | undefined = path;
      let page = 0;

      while (next && page < maxPages) {
        const result: GraphPage<T> = await request<GraphPage<T>>(next, scopes, version, options);
        values.push(...(result.value ?? []));
        next = result['@odata.nextLink'];
        page += 1;
      }

      return values;
    },
    async getDataUrl(
      path: string,
      scopes = graphReadScopes,
      version: GraphVersion = 'v1.0',
      options: GraphRequestOptions = {},
    ): Promise<string> {
      const url = toGraphUrl(path, version);
      throwIfAborted(options.signal);
      const token = await getToken(scopes);
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'image/*',
        },
        signal: options.signal,
      });

      if (!response.ok) {
        throw await graphErrorFromResponse(response);
      }

      return blobToDataUrl(await response.blob(), response.headers.get('content-type'));
    },
  };
}

export function isPermissionError(error: unknown): error is GraphError {
  return error instanceof GraphError && (error.status === 401 || error.status === 403);
}

export function toGraphUrl(path: string, version: GraphVersion): string {
  const trimmed = path.trim();
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(trimmed) || trimmed.startsWith('//')) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new GraphError(0, 'Invalid Microsoft Graph request URL.', 'InvalidGraphUrl');
    }

    if (parsed.origin !== TRUSTED_GRAPH_ORIGIN) {
      throw new GraphError(
        0,
        `Refusing Microsoft Graph request to untrusted origin (${parsed.origin}).`,
        'UntrustedGraphOrigin',
      );
    }

    return parsed.toString();
  }

  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const resolved = new URL(`/${version}${normalized}`, TRUSTED_GRAPH_ORIGIN);
  if (resolved.origin !== TRUSTED_GRAPH_ORIGIN) {
    throw new GraphError(0, 'Refusing Microsoft Graph request to untrusted origin.', 'UntrustedGraphOrigin');
  }

  return resolved.toString();
}

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 503;
}

export function retryDelayMs(retryAfterHeader: string | null, attempt: number): number {
  const fallback = Math.min(BASE_RETRY_DELAY_MS * 2 ** attempt, MAX_RETRY_DELAY_MS);
  if (!retryAfterHeader) {
    return fallback;
  }

  const trimmed = retryAfterHeader.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const seconds = Number(trimmed);
    if (Number.isFinite(seconds)) {
      return Math.min(Math.max(0, Math.ceil(seconds * 1000)), MAX_RETRY_DELAY_MS);
    }
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    return Math.min(Math.max(0, parsedDate - Date.now()), MAX_RETRY_DELAY_MS);
  }

  return fallback;
}

function createAbortError(): Error {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw createAbortError();
  }
}

function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function graphErrorFromResponse(response: Response): Promise<GraphError> {
  let message = response.statusText;
  let code: string | undefined;

  try {
    const body = (await response.clone().json()) as {
      error?: { code?: string; message?: string };
    };
    message = body.error?.message ?? message;
    code = body.error?.code;
  } catch {
    try {
      message = (await response.text()) || message;
    } catch {
      // Keep the status text.
    }
  }

  return new GraphError(response.status, message, code);
}

async function blobToDataUrl(blob: Blob, contentType: string | null): Promise<string> {
  const typedBlob = contentType && contentType !== blob.type ? new Blob([blob], { type: contentType }) : blob;

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read Microsoft Graph media.'));
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Microsoft Graph media was not readable.'));
    reader.readAsDataURL(typedBlob);
  });
}
