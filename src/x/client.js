// Thin client for X's internal web API (the same GraphQL endpoints x.com
// uses). Signs requests with the stored session when there is one and falls
// back to a guest token for the few operations that allow it.

// Public bearer token embedded in the x.com web client.
const BEARER =
  'AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';

const GUEST_OPS = new Set(['TweetResultByRestId', 'TweetResultsByRestIds', 'UserByScreenName', 'UserByRestId']);
const GUEST_TTL = 90 * 60 * 1000;
const TIMEOUT = 20_000;

export class XError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.code = code;
    Object.assign(this, extra);
  }
}

export class XClient {
  constructor({ session, operations, userAgent, log = () => {} }) {
    this.session = session;
    this.ops = operations;
    this.userAgent = userAgent;
    this.log = log;
    this.guest = null;
    this.guestPending = null;
    this.limits = new Map();
    this.refreshing = null;
    this.lastForcedRefresh = 0;
  }

  get canUseSession() {
    return this.session.active;
  }

  supportsGuest(op) {
    return GUEST_OPS.has(op);
  }

  #commonHeaders() {
    return {
      authorization: `Bearer ${BEARER}`,
      'user-agent': this.userAgent,
      'x-twitter-active-user': 'yes',
      'x-twitter-client-language': 'en',
      accept: '*/*',
      'accept-language': 'en-US,en;q=0.9',
      referer: 'https://x.com/',
      origin: 'https://x.com',
    };
  }

  #sessionHeaders() {
    return {
      ...this.#commonHeaders(),
      cookie: this.session.header(),
      'x-csrf-token': this.session.ct0,
      'x-twitter-auth-type': 'OAuth2Session',
    };
  }

  async #guestToken(force = false) {
    if (!force && this.guest && Date.now() - this.guest.at < GUEST_TTL) return this.guest.token;
    if (!this.guestPending) {
      this.guestPending = (async () => {
        const res = await fetch('https://api.x.com/1.1/guest/activate.json', {
          method: 'POST',
          headers: this.#commonHeaders(),
          signal: AbortSignal.timeout(TIMEOUT),
        });
        if (res.status === 429) throw new XError('rate_limited', 'X is rate limiting guest access right now.');
        if (!res.ok) throw new XError('upstream', `Guest access failed (HTTP ${res.status}).`);
        const { guest_token: token } = await res.json();
        this.guest = { token, at: Date.now() };
        return token;
      })().finally(() => {
        this.guestPending = null;
      });
    }
    return this.guestPending;
  }

  #trackLimits(op, headers) {
    const limit = headers.get('x-rate-limit-limit');
    if (!limit) return;
    this.limits.set(op, {
      limit: Number(limit),
      remaining: Number(headers.get('x-rate-limit-remaining')),
      reset: Number(headers.get('x-rate-limit-reset')) * 1000,
    });
  }

  rateLimits() {
    const now = Date.now();
    return Object.fromEntries([...this.limits].filter(([, v]) => v.reset > now));
  }

  async #fetch(url, init, label) {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
    } catch (err) {
      const timedOut = err?.name === 'TimeoutError';
      throw new XError('network', timedOut ? 'X took too long to answer.' : 'Could not reach X.', { cause: err, label });
    }
  }

  async graphql(op, variables, { auth = 'auto', retried = false } = {}) {
    const useSession = auth !== 'guest' && this.session.active;
    if (!useSession && (auth === 'session' || !GUEST_OPS.has(op))) {
      throw new XError('auth_required', 'This needs an X session. Add your cookies in Settings.');
    }

    const { id, features, fieldToggles } = this.ops.request(op);
    const params = new URLSearchParams({ variables: JSON.stringify(variables), features: JSON.stringify(features) });
    if (Object.keys(fieldToggles).length) params.set('fieldToggles', JSON.stringify(fieldToggles));
    const host = useSession ? 'https://x.com/i/api/graphql' : 'https://api.x.com/graphql';
    const headers = useSession
      ? this.#sessionHeaders()
      : { ...this.#commonHeaders(), 'x-guest-token': await this.#guestToken() };

    const res = await this.#fetch(`${host}/${id}/${op}?${params}`, { headers }, op);
    this.#trackLimits(op, res.headers);
    if (useSession) this.session.absorb(res.headers.getSetCookie?.());

    if (res.status === 429) {
      const reset = Number(res.headers.get('x-rate-limit-reset')) * 1000 || Date.now() + 15 * 60_000;
      throw new XError('rate_limited', 'X is rate limiting this request.', { resetAt: reset });
    }
    // Cloudflare answers some endpoints (user-by-id lookups especially) with
    // an HTML block page. That is not an auth problem, so don't say it is.
    const html = /text\/html/i.test(res.headers.get('content-type') || '');
    if (!retried) {
      // A 404 on a GraphQL path almost always means the query id rotated.
      if (res.status === 404 && useSession && Date.now() - this.lastForcedRefresh > 10 * 60_000) {
        this.lastForcedRefresh = Date.now();
        await this.refreshOperations().catch((err) => this.log(`operations: refresh failed: ${err.message}`));
        return this.graphql(op, variables, { auth, retried: true });
      }
      if ((res.status === 401 || res.status === 403) && !useSession) {
        await this.#guestToken(true);
        return this.graphql(op, variables, { auth, retried: true });
      }
      if (res.status === 403 && html && useSession && auth !== 'session' && GUEST_OPS.has(op)) {
        return this.graphql(op, variables, { auth: 'guest', retried: true });
      }
    }
    if (res.status === 403 && html) {
      throw new XError('blocked', 'X’s firewall is turning this request away right now. Try again in a few minutes.');
    }

    const text = await res.text();
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw new XError('upstream', `X answered with HTTP ${res.status}.`, { status: res.status });
    }
    if ((res.status === 401 || res.status === 403) && useSession) {
      const codes = (body.errors || []).map((e) => e.code);
      if (!codes.length || codes.some((c) => [32, 89, 215, 239, 326, 353].includes(c))) {
        throw new XError('auth_failed', 'X did not accept the saved session. The cookies may have expired.');
      }
    }
    if (!body.data || (body.errors?.length && !Object.keys(body.data).length)) {
      throw graphqlError(body.errors, res.status);
    }
    return body.data;
  }

  async rest(path, params = {}) {
    if (!this.session.active) throw new XError('auth_required', 'This needs an X session. Add your cookies in Settings.');
    const url = `https://x.com/i/api${path}?${new URLSearchParams(params)}`;
    const res = await this.#fetch(url, { headers: this.#sessionHeaders() }, path);
    this.#trackLimits(path, res.headers);
    this.session.absorb(res.headers.getSetCookie?.());
    if (res.status === 429) throw new XError('rate_limited', 'X is rate limiting this request.');
    if (res.status === 401 || res.status === 403) throw new XError('auth_failed', 'X did not accept the saved session.');
    if (!res.ok) throw new XError('upstream', `X answered with HTTP ${res.status}.`, { status: res.status });
    return res.json();
  }

  async refreshOperations() {
    if (!this.session.active) return 0;
    if (!this.refreshing) {
      const fetchText = async (url) => {
        const headers = url.includes('abs.twimg.com')
          ? { 'user-agent': this.userAgent }
          : { 'user-agent': this.userAgent, cookie: this.session.header(), accept: 'text/html' };
        const res = await this.#fetch(url, { headers }, 'discovery');
        if (!res.ok) throw new Error(`${url} answered ${res.status}`);
        return res.text();
      };
      this.refreshing = this.ops.refresh(fetchText).finally(() => {
        this.refreshing = null;
      });
    }
    return this.refreshing;
  }

  // Follows t.co / pic.x.com short links one hop at a time without fetching
  // the destination itself.
  async expandShortLink(url) {
    let current = url;
    for (let hop = 0; hop < 4; hop++) {
      const { hostname } = new URL(current);
      if (!/^(t\.co|pic\.(x|twitter)\.com)$/i.test(hostname)) return current;
      const res = await this.#fetch(current, { method: 'GET', redirect: 'manual', headers: { 'user-agent': this.userAgent } }, 'shortlink');
      const next = res.headers.get('location');
      if (!next) {
        // t.co sometimes answers 200 with a meta refresh
        const html = await res.text();
        const m = /URL=([^"'>\s]+)/i.exec(html) || /<title>(https?:\/\/[^<]+)<\/title>/i.exec(html);
        if (!m) return current;
        current = m[1];
      } else {
        current = new URL(next, current).toString();
      }
    }
    return current;
  }
}

function graphqlError(errors = [], status) {
  const first = errors[0] || {};
  const msg = String(first.message || '');
  if (first.code === 144 || /no status found|not found/i.test(msg)) return new XError('not_found', 'This post doesn’t exist.');
  if (/suspend/i.test(msg)) return new XError('suspended', 'This account is suspended.');
  if (first.code === 88 || /rate limit/i.test(msg)) return new XError('rate_limited', 'X is rate limiting this request.');
  if (first.code === 32 || first.code === 89 || /authenticat/i.test(msg)) return new XError('auth_failed', 'X did not accept the saved session.');
  return new XError('upstream', msg ? `X returned an error: ${msg}` : `X answered with HTTP ${status}.`);
}
