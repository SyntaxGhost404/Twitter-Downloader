import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { timingSafeEqual } from 'node:crypto';

import { config } from './config.js';
import { ensureAssets } from './apk/extract.js';
import { Session } from './x/session.js';
import { Operations } from './x/operations.js';
import { XClient, XError } from './x/client.js';
import { XService } from './x/service.js';
import { parseInput } from './x/links.js';
import { TtlCache } from './lib/cache.js';
import { MediaService, HttpError } from './media.js';

const pkg = JSON.parse(fs.readFileSync(path.join(config.root, 'package.json'), 'utf8'));
const log = (...args) => console.log(new Date().toISOString().slice(11, 19), ...args);

// ------------------------------------------------------------------ wiring

const assets = ensureAssets({ root: config.root, outDir: config.generatedDir, log: (m) => log(`[assets] ${m}`) });
if (assets.status === 'pointer') log('[assets] the APK is still a Git LFS pointer; run "git lfs pull" for the original icons and fonts');
if (assets.status === 'failed') log(`[assets] extraction failed: ${assets.error}`);

const session = new Session({ dataDir: config.dataDir, root: config.root, log });
const operations = new Operations({ dataDir: config.dataDir, log });
const client = new XClient({ session, operations, userAgent: config.userAgent, log });
const service = new XService({ client, cache: new TtlCache({ max: 800 }), log });
const media = new MediaService({ userAgent: config.userAgent, ffmpeg: config.ffmpeg, log });

// ------------------------------------------------------------------ helpers

const STATUS_FOR = {
  bad_request: 400,
  auth_required: 401,
  auth_failed: 401,
  not_found: 404,
  suspended: 410,
  unavailable: 410,
  rate_limited: 429,
  blocked: 503,
  network: 502,
  upstream: 502,
};

function sendJson(res, status, body, headers = {}) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': data.length,
    'cache-control': 'no-store',
    ...headers,
  });
  res.end(data);
}

function sendError(res, err) {
  if (res.headersSent) return res.destroy();
  if (err instanceof XError) {
    const body = { error: { code: err.code, message: err.message } };
    if (err.resetAt) body.error.resetAt = err.resetAt;
    return sendJson(res, STATUS_FOR[err.code] || 502, body);
  }
  if (err instanceof HttpError) return sendJson(res, err.status, { error: { code: 'http', message: err.message } });
  log('unexpected error:', err);
  sendJson(res, 500, { error: { code: 'internal', message: 'Something went wrong on our side.' } });
}

async function readJson(req, limit = 256 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'Request body too large.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  } catch {
    throw new HttpError(400, 'Expected a JSON body.');
  }
}

const isId = (v) => /^\d{1,25}$/.test(v || '');

// ------------------------------------------------------------------ routes

const routes = [];
function route(method, pattern, handler) {
  const keys = [];
  const re = new RegExp(
    '^' + pattern.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '/?$',
  );
  routes.push({ method, re, keys, handler });
}

route('GET', '/api/status', async (req, res) => {
  let viewer = null;
  let sessionError = null;
  if (session.active) {
    try {
      viewer = await service.viewer();
    } catch (err) {
      sessionError = err instanceof XError ? err.message : 'Could not verify the session.';
    }
  }
  let meta = null;
  try {
    meta = JSON.parse(fs.readFileSync(path.join(config.generatedDir, 'meta.json'), 'utf8'));
  } catch {}
  sendJson(res, 200, {
    app: { name: config.appName, version: pkg.version },
    session: {
      active: session.active,
      source: session.source,
      editable: config.allowSessionEdits,
      viewer: viewer && { id: viewer.id, screenName: viewer.screenName, name: viewer.name, avatar: viewer.avatar, avatarShape: viewer.avatarShape, verified: viewer.verified },
      error: sessionError,
    },
    features: { gif: media.ffmpeg, replies: session.active, timelines: session.active, search: session.active },
    assets: meta ? { source: meta.source, version: meta.app?.versionName || null, icons: meta.icons, fonts: meta.fonts.length } : null,
    limits: client.rateLimits(),
  });
});

route('GET', '/api/resolve', async (req, res, _p, url) => {
  let parsed = parseInput(url.searchParams.get('q'));
  if (parsed.type === 'short') {
    const expanded = await client.expandShortLink(parsed.url);
    parsed = parseInput(expanded);
    if (parsed.type === 'short') parsed = { type: 'unknown' };
  }
  if (parsed.type === 'user' && parsed.userId && !parsed.screenName) {
    const user = await service.user({ userId: parsed.userId });
    parsed.screenName = user.screenName;
  }
  sendJson(res, 200, parsed);
});

route('GET', '/api/post/:id', async (req, res, { id }) => {
  if (!isId(id)) throw new HttpError(400, 'That is not a post id.');
  sendJson(res, 200, await service.post(id));
});

route('GET', '/api/post/:id/replies', async (req, res, { id }, url) => {
  if (!isId(id)) throw new HttpError(400, 'That is not a post id.');
  const cursor = url.searchParams.get('cursor');
  if (!cursor) throw new HttpError(400, 'Missing cursor.');
  sendJson(res, 200, await service.replies(id, cursor));
});

route('GET', '/api/user/:name', async (req, res, { name }) => {
  // X handles are at most 15 characters, so anything else can't exist
  if (!/^[A-Za-z0-9_]{1,15}$/.test(name)) throw new XError('not_found', 'This account doesn’t exist.');
  sendJson(res, 200, { user: await service.user({ screenName: name }) });
});

route('GET', '/api/user-id/:id', async (req, res, { id }) => {
  if (!isId(id)) throw new HttpError(400, 'That is not a user id.');
  sendJson(res, 200, { user: await service.user({ userId: id }) });
});

route('GET', '/api/timeline/:userId/:tab', async (req, res, { userId, tab }, url) => {
  if (!isId(userId)) throw new HttpError(400, 'That is not a user id.');
  sendJson(res, 200, await service.timeline(userId, tab, url.searchParams.get('cursor')));
});

route('GET', '/api/search/users', async (req, res, _p, url) => {
  sendJson(res, 200, { users: await service.searchUsers(url.searchParams.get('q')) });
});

route('GET', '/api/media', async (req, res, _p, url) => {
  await media.proxy(req, res, url.searchParams.get('u'), url.searchParams.get('dl'));
});

route('HEAD', '/api/media', async (req, res, _p, url) => {
  await media.proxy(req, res, url.searchParams.get('u'), url.searchParams.get('dl'));
});

route('GET', '/api/media/size', async (req, res, _p, url) => {
  const info = await media.size(url.searchParams.get('u'));
  sendJson(res, 200, info, { 'cache-control': info.bytes ? 'public, max-age=3600' : 'no-store' });
});

route('GET', '/api/gif', async (req, res, _p, url) => {
  await media.gif(req, res, url.searchParams.get('u'), url.searchParams.get('dl'));
});

route('POST', '/api/zip', async (req, res) => {
  const body = await readJson(req, 2 * 1024 * 1024);
  const token = media.createZip(body);
  sendJson(res, 200, { url: `/api/zip/${token}` });
});

route('GET', '/api/zip/:token', async (req, res, { token }) => {
  await media.streamZip(req, res, token);
});

route('POST', '/api/session', async (req, res) => {
  if (!config.allowSessionEdits) throw new HttpError(403, 'Session changes are disabled on this server.');
  const { cookies } = await readJson(req);
  const previous = new Map(session.jar);
  const previousSource = session.source;
  try {
    session.replace(cookies);
  } catch (err) {
    throw new HttpError(400, err.message);
  }
  try {
    const viewer = await service.viewer({ fresh: true });
    if (!viewer) throw new XError('auth_failed', 'X did not return an account for these cookies.');
    service.cache.clear();
    client.refreshOperations().catch((err) => log(`operations: ${err.message}`));
    sendJson(res, 200, { ok: true, viewer });
  } catch (err) {
    if (err instanceof XError && (err.code === 'auth_failed' || err.code === 'auth_required')) {
      session.jar = previous;
      session.source = previousSource;
      if (previous.get('auth_token')) session.persist();
      else session.clear();
      throw new HttpError(400, 'X didn’t accept those cookies. Export them again while logged in to x.com.');
    }
    throw err;
  }
});

route('DELETE', '/api/session', async (req, res) => {
  if (!config.allowSessionEdits) throw new HttpError(403, 'Session changes are disabled on this server.');
  session.clear();
  service.cache.clear();
  sendJson(res, 200, { ok: true });
});

// ------------------------------------------------------------------ static

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.otf': 'font/otf',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg', '.txt', '.otf']);
const gzCache = new Map();

const CSP = [
  "default-src 'self'",
  "img-src 'self' data: blob: https://pbs.twimg.com https://abs.twimg.com",
  "media-src 'self' blob: https://video.twimg.com https://pbs.twimg.com",
  "connect-src 'self' https://pbs.twimg.com https://video.twimg.com",
  "style-src 'self' 'unsafe-inline'",
  "script-src 'self'",
  "font-src 'self'",
  "worker-src 'self'",
  "manifest-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join('; ');

function resolveStatic(pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (rel.includes('\0')) return null;
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(config.publicDir, rel));
  if (!file.startsWith(config.publicDir + path.sep)) return null;
  // icons: fall back to the bundled set when the APK was not available
  if (rel === '/icons.svg') {
    const generated = path.join(config.generatedDir, 'icons.svg');
    return fs.existsSync(generated) ? generated : path.join(config.publicDir, 'img', 'icons-fallback.svg');
  }
  try {
    if (fs.statSync(file).isFile()) return file;
  } catch {}
  return null;
}

function serveFile(req, res, file, status = 200) {
  const stat = fs.statSync(file);
  const ext = path.extname(file).toLowerCase();
  const etag = `"${stat.size.toString(36)}-${Math.floor(stat.mtimeMs).toString(36)}"`;
  const rel = path.relative(config.publicDir, file);
  const longCache = rel.startsWith('generated') || rel.startsWith('img') || rel.startsWith('fonts');
  const headers = {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': longCache ? 'public, max-age=604800' : 'no-cache',
    etag,
  };
  if (ext === '.html') headers['content-security-policy'] = CSP;
  if (path.basename(file) === 'sw.js') headers['service-worker-allowed'] = '/';

  if (status === 200 && req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }

  let body = fs.readFileSync(file);
  if (COMPRESSIBLE.has(ext) && /\bgzip\b/.test(req.headers['accept-encoding'] || '') && body.length > 1024) {
    const key = `${file}:${etag}`;
    if (!gzCache.has(key)) gzCache.set(key, zlib.gzipSync(body, { level: 9 }));
    body = gzCache.get(key);
    headers['content-encoding'] = 'gzip';
    headers.vary = 'accept-encoding';
  }
  headers['content-length'] = body.length;
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

// ------------------------------------------------------------------ server

function authorized(req) {
  if (!config.accessPassword) return true;
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return false;
  const [user, ...rest] = Buffer.from(header.slice(6), 'base64').toString('utf8').split(':');
  const given = Buffer.from(`${user}:${rest.join(':')}`);
  const expected = Buffer.from(`${config.accessUser}:${config.accessPassword}`);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

const server = http.createServer(async (req, res) => {
  const started = Date.now();
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('x-frame-options', 'DENY');
  if (config.logRequests) res.on('finish', () => log(req.method, req.url, res.statusCode, `${Date.now() - started}ms`));

  if (!authorized(req)) {
    res.writeHead(401, { 'www-authenticate': `Basic realm="${config.appName}", charset="UTF-8"`, 'content-type': 'text/plain' });
    return res.end('Authentication required.');
  }

  let url;
  try {
    url = new URL(req.url, 'http://local');
  } catch {
    res.writeHead(400);
    return res.end();
  }

  if (url.pathname.startsWith('/api/')) {
    const match = routes.find((r) => r.method === req.method && r.re.test(url.pathname));
    if (!match) {
      const exists = routes.some((r) => r.re.test(url.pathname));
      return sendJson(res, exists ? 405 : 404, { error: { code: 'http', message: exists ? 'Method not allowed.' : 'No such endpoint.' } });
    }
    try {
      const values = match.re.exec(url.pathname).slice(1).map(decodeURIComponent);
      const params = Object.fromEntries(match.keys.map((k, i) => [k, values[i]]));
      await match.handler(req, res, params, url);
    } catch (err) {
      sendError(res, err instanceof URIError ? new HttpError(400, 'Malformed URL.') : err);
    }
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405);
    return res.end();
  }

  try {
    const file = resolveStatic(url.pathname);
    if (file) return serveFile(req, res, file);
    // Anything that looks like a file but is missing is a real 404.
    if (/\.[a-z0-9]{2,5}$/i.test(url.pathname)) {
      res.writeHead(404, { 'content-type': 'text/plain' });
      return res.end('Not found');
    }
    // Client-side routes: /<user>, /<user>/status/<id>, /settings …
    serveFile(req, res, path.join(config.publicDir, 'index.html'));
  } catch (err) {
    log('static error:', err.message);
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
    res.end();
  }
});

// A bug in one request should never take the whole server down.
process.on('unhandledRejection', (err) => log('unhandled rejection:', err));
process.on('uncaughtException', (err) => log('uncaught exception:', err));

server.listen(config.port, config.host, () => {
  log(`${config.appName} ${pkg.version} listening on http://localhost:${config.port}`);
  log(session.active ? `X session loaded from ${session.source}` : 'no X session configured; running in guest mode');
  if (!media.ffmpeg) log('ffmpeg not found; GIF conversion is disabled');
  if (session.active && operations.stale) {
    client.refreshOperations().catch((err) => log(`operations: refresh skipped (${err.message})`));
  }
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    server.close();
    process.exit(0);
  });
}
