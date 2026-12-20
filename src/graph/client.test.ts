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
    expect(fetchSpy.mock.calls[0]?.[1]?.signal).toBe(controller.signal);
  });

  it('clamps Retry-After header delays safely and falls back to exponential backoff', () => {
    expect(retryDelayMs('120', 0)).toBe(10_000);
    expect(retryDelayMs('0', 0)).toBe(0);
    expect(retryDelayMs(null, 0)).toBe(250);
    expect(retryDelayMs(null, 1)).toBe(500);
  });
});
