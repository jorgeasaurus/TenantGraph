import { graphReadScopes } from '../auth/msal';

const TRUSTED_GRAPH_ORIGIN = 'https://graph.microsoft.com';
const MAX_TRANSIENT_RETRIES = 2;
const MAX_RETRY_DELAY_MS = 10_000;
const BASE_RETRY_DELAY_MS = 250;
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_CONCURRENT_REQUESTS = 8;
const ALLOWED_MEDIA_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
]);

export type GraphVersion = 'v1.0' | 'beta';
export type TokenProvider = (scopes?: string[]) => Promise<string>;

export type GraphPage<T> = {
  value?: T[];
  '@odata.nextLink'?: string;
};

export type GraphRequestOptions = {
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
};

export type GraphClientOptions = {
  maxConcurrent?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  timeoutMs?: number;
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
  const defaultTimeoutMs = clientOptions.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const runWithConcurrencyLimit = createConcurrencyLimiter(
    clientOptions.maxConcurrent ?? DEFAULT_MAX_CONCURRENT_REQUESTS,
  );

  async function executeWithRetry<T>(
    path: string,
    scopes: string[],
    version: GraphVersion,
    headers: Record<string, string>,
    options: GraphRequestOptions,
    parseResponse: (response: Response) => Promise<T>,
  ): Promise<T> {
    const url = toGraphUrl(path, version);
    throwIfAborted(options.signal);
    const token = await getToken(scopes);
    const requestTimeoutMs = options.timeoutMs ?? defaultTimeoutMs;

    for (let attempt = 0; ; attempt += 1) {
      throwIfAborted(options.signal);
      let retryDelay: number | null = null;

      const outcome = await runWithConcurrencyLimit(options.signal, async () => {
        throwIfAborted(options.signal);
        const { signal, cleanup } = createAttemptSignal(options.signal, requestTimeoutMs);

        try {
          const response = await fetch(url, {
            headers: {
              Authorization: `Bearer ${token}`,
              ...headers,
            },
            signal,
          });

          if (response.ok) {
            return { ok: true as const, value: await parseResponse(response) };
          }

          if (isRetryableStatus(response.status) && attempt < MAX_TRANSIENT_RETRIES) {
            retryDelay = retryDelayMs(response.headers.get('retry-after'), attempt);
            void response.body?.cancel?.().catch(() => undefined);
            return { ok: false as const };
          }

          throw await graphErrorFromResponse(response);
        } finally {
          cleanup();
        }
      });

      if (outcome.ok) {
        return outcome.value;
      }

      if (retryDelay !== null) {
        await sleep(retryDelay, options.signal);
      }
    }
  }

  async function request<T>(
    path: string,
    scopes = graphReadScopes,
    version: GraphVersion = 'v1.0',
    options: GraphRequestOptions = {},
  ): Promise<T> {
    return executeWithRetry<T>(
      path,
      scopes,
      version,
      {
        Accept: 'application/json',
        ...options.headers,
      },
      options,
      async (response) => (await response.json()) as T,
    );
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
      return executeWithRetry<string>(
        path,
        scopes,
        version,
        {
          Accept: 'image/*',
          ...options.headers,
        },
        options,
        async (response) => blobToDataUrl(await response.blob(), response.headers.get('content-type')),
      );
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

function createAttemptSignal(
  callerSignal: AbortSignal | undefined,
  timeoutMs: number,
): { signal: AbortSignal; cleanup: () => void } {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!callerSignal) {
    return { signal: timeoutSignal, cleanup: () => undefined };
  }
  if (typeof AbortSignal.any === 'function') {
    return {
      signal: AbortSignal.any([callerSignal, timeoutSignal]),
      cleanup: () => undefined,
    };
  }

  const controller = new AbortController();
  const forward = (source: AbortSignal) => {
    if (!controller.signal.aborted) {
      controller.abort(source.reason);
    }
  };
  const onCallerAbort = () => forward(callerSignal);
  const onTimeout = () => forward(timeoutSignal);

  if (callerSignal.aborted) {
    forward(callerSignal);
  } else {
    callerSignal.addEventListener('abort', onCallerAbort, { once: true });
    timeoutSignal.addEventListener('abort', onTimeout, { once: true });
  }

  return {
    signal: controller.signal,
    cleanup: () => {
      callerSignal.removeEventListener('abort', onCallerAbort);
      timeoutSignal.removeEventListener('abort', onTimeout);
    },
  };
}

function createConcurrencyLimiter(maxConcurrent: number) {
  const limit = Math.max(1, Math.floor(maxConcurrent));
  let active = 0;
  const queue: Array<() => void> = [];

  const acquire = (signal?: AbortSignal): Promise<void> => {
    throwIfAborted(signal);
    if (active < limit) {
      active += 1;
      return Promise.resolve();
    }

    return new Promise<void>((resolve, reject) => {
      const entry = () => {
        signal?.removeEventListener('abort', onAbort);
        active += 1;
        resolve();
      };
      const onAbort = () => {
        const index = queue.indexOf(entry);
        if (index >= 0) {
          queue.splice(index, 1);
        }
        reject(createAbortError());
      };
      queue.push(entry);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  };

  const release = () => {
    active = Math.max(0, active - 1);
    const next = queue.shift();
    if (next) {
      next();
    }
  };

  return async <T>(signal: AbortSignal | undefined, task: () => Promise<T>): Promise<T> => {
    await acquire(signal);
    try {
      return await task();
    } finally {
      release();
    }
  };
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
  const rawType = (contentType ?? blob.type).split(';')[0]?.trim().toLowerCase() ?? '';
  if (!ALLOWED_MEDIA_MIME_TYPES.has(rawType)) {
    throw new GraphError(
      0,
      `Unsupported Microsoft Graph media MIME type (${rawType || 'unknown'}).`,
      'UnsupportedMediaType',
    );
  }

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return `data:${rawType};base64,${globalThis.btoa(binary)}`;
}
