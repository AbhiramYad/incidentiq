const TOKEN_KEY = 'incidentiq.token';

export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }

  /** { field: message } for showing errors next to form inputs. */
  get fieldErrors() {
    if (!Array.isArray(this.details)) return {};
    return Object.fromEntries(this.details.map((d) => [d.field, d.message]));
  }
}

export const tokenStore = {
  get: () => localStorage.getItem(TOKEN_KEY),
  set: (token) => localStorage.setItem(TOKEN_KEY, token),
  clear: () => localStorage.removeItem(TOKEN_KEY),
};

let onUnauthorized = () => {};
/** Lets the auth context log the user out when any request gets a 401. */
export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler;
}

/**
 * Thin fetch wrapper: adds the token, sends/parses JSON, and turns every
 * failure (HTTP error, network error, bad JSON) into an ApiError.
 */
export async function request(path, { method = 'GET', body, query } = {}) {
  const url = new URL(`/api${path}`, window.location.origin);
  Object.entries(query ?? {}).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
  });

  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = tokenStore.get();
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Is the API running?');
  }

  let payload = null;
  const text = await response.text();
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      throw new ApiError(response.status, `Unexpected response from server (${response.status})`);
    }
  }

  if (!response.ok) {
    if (response.status === 401 && token) onUnauthorized();
    throw new ApiError(response.status, payload?.error?.message ?? `Request failed (${response.status})`, payload?.error?.details);
  }
  return payload;
}

/**
 * Fetches a file (not JSON) with the token, e.g. a Markdown export.
 * Returns { blob, filename }; errors become ApiError like request().
 */
export async function download(path) {
  const token = tokenStore.get();
  let response;
  try {
    response = await fetch(new URL(`/api${path}`, window.location.origin), {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Is the API running?');
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    if (response.status === 401 && token) onUnauthorized();
    throw new ApiError(response.status, payload?.error?.message ?? `Download failed (${response.status})`, payload?.error?.details);
  }
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const filename = disposition.match(/filename="([^"]+)"/)?.[1] ?? 'download';
  return { blob: await response.blob(), filename };
}
