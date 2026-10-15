// JSON client for the Snag server.

export class ApiError extends Error {
  constructor(status, error = {}) {
    super(error.message || `Request failed (${status})`);
    this.status = status;
    this.code = error.code || 'http';
    this.resetAt = error.resetAt || null;
  }
}

async function request(path, { method = 'GET', body, signal } = {}) {
  let res;
  try {
    res = await fetch(path, {
      method,
      signal,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err.name === 'AbortError') throw err;
    throw new ApiError(0, { code: 'offline', message: 'Can’t reach Snag. Check your connection.' });
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    // non-JSON (proxy error page, etc.)
  }
  if (!res.ok) throw new ApiError(res.status, data?.error);
  return data;
}

const q = (params) => {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v != null && v !== '')).toString();
  return s ? `?${s}` : '';
};

let statusPromise = null;

export const api = {
  status(force = false) {
    if (force || !statusPromise) {
      statusPromise = request('/api/status').catch((err) => {
        statusPromise = null;
        throw err;
      });
    }
    return statusPromise;
  },
  resolve: (input, signal) => request(`/api/resolve${q({ q: input })}`, { signal }),
  post: (id, signal) => request(`/api/post/${id}`, { signal }),
  replies: (id, cursor, signal) => request(`/api/post/${id}/replies${q({ cursor })}`, { signal }),
  user: (screenName, signal) => request(`/api/user/${encodeURIComponent(screenName)}`, { signal }),
  timeline: (userId, tab, cursor, signal) => request(`/api/timeline/${userId}/${tab}${q({ cursor })}`, { signal }),
  searchUsers: (query, signal) => request(`/api/search/users${q({ q: query })}`, { signal }),
  mediaSize: (url, signal) => request(`/api/media/size${q({ u: url })}`, { signal }),
  zip: (name, files) => request('/api/zip', { method: 'POST', body: { name, files } }),
  saveSession: (cookies) => request('/api/session', { method: 'POST', body: { cookies } }),
  clearSession: () => request('/api/session', { method: 'DELETE' }),
};

export const mediaProxy = (url, filename) => `/api/media${q({ u: url, dl: filename })}`;
export const gifUrl = (url, filename) => `/api/gif${q({ u: url, dl: filename })}`;

export function errorCopy(err) {
  if (!(err instanceof ApiError)) return { title: 'Something went wrong', body: 'Try reloading the page.' };
  switch (err.code) {
    case 'not_found':
      return err.message.includes('account')
        ? { title: 'This account doesn’t exist', body: 'Try searching for another.', final: true }
        : { title: 'Hmm…this page doesn’t exist.', body: 'The post may have been deleted, or the link is wrong.', final: true };
    case 'suspended':
      return { title: 'Account suspended', body: 'X suspends accounts which violate the X Rules.', final: true };
    case 'unavailable':
      return { title: 'This account is unavailable', body: 'It may be restricted or temporarily locked.', final: true };
    case 'rate_limited': {
      const mins = err.resetAt ? Math.max(1, Math.ceil((err.resetAt - Date.now()) / 60000)) : null;
      return { title: 'Slow down a little', body: mins ? `X is rate limiting requests. Try again in about ${mins} minute${mins === 1 ? '' : 's'}.` : 'X is rate limiting requests. Try again in a few minutes.' };
    }
    case 'blocked':
      return { title: 'X turned this request away', body: err.message };
    case 'auth_required':
      return { title: 'This needs an X session', body: err.message, session: true };
    case 'auth_failed':
      return { title: 'Your X session stopped working', body: 'The cookies may have expired or been logged out. Paste fresh ones in Settings.', session: true };
    case 'offline':
      return { title: 'You’re offline', body: err.message };
    case 'network':
    case 'upstream':
      return { title: 'X isn’t answering right now', body: err.message };
    default:
      return { title: 'Something went wrong', body: err.message };
  }
}
