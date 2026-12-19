import { afterEach, describe, expect, test, vi } from 'vitest';
import { ApiError, download, request, setUnauthorizedHandler, tokenStore } from '../api/client';

const respond = (status, body) => vi.fn(async () => new Response(body === undefined ? '' : JSON.stringify(body), { status }));

afterEach(() => {
  vi.unstubAllGlobals();
  tokenStore.clear();
});

describe('api client', () => {
  test('sends the token and JSON body, and drops empty query params', async () => {
    tokenStore.set('abc');
    const fetchMock = respond(200, { data: 1 });
    vi.stubGlobal('fetch', fetchMock);

    await request('/incidents', { method: 'POST', body: { a: 1 }, query: { status: 'active', search: '' } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/incidents\?status=active$/);
    expect(init.headers.Authorization).toBe('Bearer abc');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(init.body).toBe('{"a":1}');
  });

  test('turns API errors into ApiError with field errors', async () => {
    vi.stubGlobal('fetch', respond(400, { error: { message: 'Validation failed', details: [{ field: 'email', message: 'Bad email' }] } }));
    const err = await request('/auth/login', { method: 'POST', body: {} }).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(400);
    expect(err.fieldErrors).toEqual({ email: 'Bad email' });
  });

  test('network failures become a friendly ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const err = await request('/health').catch((e) => e);
    expect(err.status).toBe(0);
    expect(err.message).toMatch(/Cannot reach the server/);
  });

  test('a 401 with a stored token triggers logout', async () => {
    tokenStore.set('expired');
    const onUnauthorized = vi.fn();
    setUnauthorizedHandler(onUnauthorized);
    vi.stubGlobal('fetch', respond(401, { error: { message: 'Session expired' } }));
    await request('/incidents').catch(() => {});
    expect(onUnauthorized).toHaveBeenCalledOnce();
  });
});

describe('download', () => {
  test('returns the file and the name from Content-Disposition', async () => {
    tokenStore.set('abc');
    const fetchMock = vi.fn(async () =>
      new Response('# Post-mortem', {
        status: 200,
        headers: { 'Content-Type': 'text/markdown', 'Content-Disposition': 'attachment; filename="INC-001-postmortem.md"' },
      })
    );
    vi.stubGlobal('fetch', fetchMock);
    const { blob, filename } = await download('/incidents/1/postmortem/export');
    expect(filename).toBe('INC-001-postmortem.md');
    expect(await blob.text()).toBe('# Post-mortem');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer abc');
  });

  test('turns an error response into ApiError', async () => {
    vi.stubGlobal('fetch', respond(404, { error: { message: 'No post-mortem yet for incident #1' } }));
    const err = await download('/incidents/1/postmortem/export').catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(404);
    expect(err.message).toMatch(/No post-mortem yet/);
  });
});
