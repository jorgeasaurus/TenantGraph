import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGraphClient, GraphError, retryDelayMs, toGraphUrl } from './client';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('toGraphUrl', () => {
  it('resolves relative paths under https://graph.microsoft.com', () => {
    expect(toGraphUrl('/users?$top=10', 'v1.0')).toBe('https://graph.microsoft.com/v1.0/users?$top=10');
    expect(toGraphUrl('deviceManagement/managedDevices', 'beta')).toBe(
      'https://graph.microsoft.com/beta/deviceManagement/managedDevices',
    );
  });

  it('allows valid https://graph.microsoft.com @odata.nextLink URLs', () => {
    const nextLink = 'https://graph.microsoft.com/v1.0/users?$skiptoken=abc123';
    expect(toGraphUrl(nextLink, 'v1.0')).toBe(nextLink);
  });

  it('rejects off-origin, non-HTTPS, and protocol-relative URLs fail-closed', () => {
    expect(() => toGraphUrl('https://evil.example/v1.0/users', 'v1.0')).toThrow(GraphError);
    expect(() => toGraphUrl('http://graph.microsoft.com/v1.0/users', 'v1.0')).toThrow(GraphError);
    expect(() => toGraphUrl('//evil.example/v1.0/users', 'v1.0')).toThrow(GraphError);
  });
});

describe('createGraphClient resilience and security', () => {
  it('never calls getToken or fetch for an off-origin @odata.nextLink', async () => {
    const getToken = vi.fn().mockResolvedValue('secret-token');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const client = createGraphClient(getToken);

    await expect(client.getPage('https://evil.example/v1.0/users')).rejects.toMatchObject({
      code: 'UntrustedGraphOrigin',
      name: 'GraphError',
    });

    expect(getToken).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('retries 429 Too Many Requests honoring Retry-After up to 2 times and succeeds', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'TooManyRequests', message: 'Slow down' } }), {
          status: 429,
          headers: { 'Retry-After': '1' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 'ServiceUnavailable', message: 'Try again' } }), {
          status: 503,
          headers: { 'Retry-After': '2' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ value: [{ id: 'u1' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

    const client = createGraphClient(async () => 'token', { sleep });
    const page = await client.getPage<{ id: string }>('/users');

    expect(page.value).toEqual([{ id: 'u1' }]);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenNthCalledWith(1, 1000, undefined);
    expect(sleep).toHaveBeenNthCalledWith(2, 2000, undefined);
  });

  it('throws GraphError after exhausting max 2 transient retries', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ error: { code: 'TooManyRequests', message: 'Throttled' } }), {
          status: 429,
          headers: { 'Retry-After': '0' },
        }),
    );

    const client = createGraphClient(async () => 'token', { sleep });

    await expect(client.getPage('/users')).rejects.toMatchObject({
      status: 429,
      code: 'TooManyRequests',
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('forwards AbortSignal to fetch and rejects immediately without retrying when aborted', async () => {
    const controller = new AbortController();
    const sleep = vi.fn(async (_ms: number, signal?: AbortSignal) => {
      controller.abort();
      if (signal?.aborted) {
        throw new DOMException('The operation was aborted.', 'AbortError');
      }
    });
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { code: 'TooManyRequests', message: 'Throttled' } }), {
        status: 429,
        headers: { 'Retry-After': '1' },
      }),
    );

    const client = createGraphClient(async () => 'token', { sleep });

    await expect(
      client.getPage('/users', undefined, 'v1.0', { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const passedSignal = fetchSpy.mock.calls[0]?.[1]?.signal;
    expect(passedSignal).toBeInstanceOf(AbortSignal);
    expect(passedSignal?.aborted).toBe(true);
  });

  it('retries 429 and 503 responses in getDataUrl honoring Retry-After and returns raster data URL', async () => {
    const sleep = vi.fn().mockResolvedValue(undefined);
    const pngBytes = new Uint8Array([137, 80, 78, 71]);
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response('Throttled', {
          status: 429,
          headers: { 'Retry-After': '1' },
        }),
      )
      .mockResolvedValueOnce(
        new Response('Unavailable', {
          status: 503,
          headers: { 'Retry-After': '2' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(pngBytes, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        }),
      );

    const client = createGraphClient(async () => 'token', { sleep });
    const dataUrl = await client.getDataUrl('/users/u1/photos/48x48/$value');

    expect(dataUrl).toBe(`data:image/png;base64,${globalThis.btoa(String.fromCharCode(...pngBytes))}`);
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(sleep).toHaveBeenNthCalledWith(1, 1000, undefined);
    expect(sleep).toHaveBeenNthCalledWith(2, 2000, undefined);
  });

  it('rejects non-raster MIME types such as image/svg+xml in getDataUrl', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('<svg xmlns="http://www.w3.org/2000/svg"></svg>', {
        status: 200,
        headers: { 'Content-Type': 'image/svg+xml' },
      }),
    );

    const client = createGraphClient(async () => 'token');
    await expect(client.getDataUrl('/users/u1/photos/48x48/$value')).rejects.toMatchObject({
      name: 'GraphError',
      code: 'UnsupportedMediaType',
    });
  });

  it('attaches an AbortSignal timeout to every Graph fetch and aborts stalled requests', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          const signal = init?.signal;
          if (!signal) {
            reject(new Error('Expected AbortSignal'));
            return;
          }
          signal.addEventListener(
            'abort',
            () => {
              reject(signal.reason ?? new DOMException('Timed out', 'TimeoutError'));
            },
            { once: true },
          );
        }),
    );

    const client = createGraphClient(async () => 'token', { timeoutMs: 20 });

    await expect(client.getPage('/users')).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  it('bounds concurrent in-flight Graph requests to maxConcurrent', async () => {
    let active = 0;
    let peak = 0;
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 15));
      active -= 1;
      return new Response(JSON.stringify({ value: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });

    const client = createGraphClient(async () => 'token', { maxConcurrent: 2 });
    await Promise.all([
      client.getPage('/users'),
      client.getPage('/groups'),
      client.getPage('/directoryRoles'),
      client.getPage('/deviceManagement/managedDevices'),
      client.getPage('/deviceAppManagement/mobileApps'),
    ]);

    expect(peak).toBeLessThanOrEqual(2);
    expect(peak).toBe(2);
  });

  it('clamps Retry-After header delays safely and falls back to exponential backoff', () => {
    expect(retryDelayMs('120', 0)).toBe(10_000);
    expect(retryDelayMs('0', 0)).toBe(0);
    expect(retryDelayMs(null, 0)).toBe(250);
    expect(retryDelayMs(null, 1)).toBe(500);
  });
});
