// Holds the X web session (cookies) the server signs its requests with.
// Accepts the usual export formats: a cookie-editor JSON array, a JSON
// object, a "name=value; name2=value2" header, or a Netscape cookies.txt.

import fs from 'node:fs';
import path from 'node:path';

const X_DOMAIN = /(^|\.)(x|twitter)\.com$/i;

export function parseCookies(input) {
  const text = String(input ?? '').trim();
  const jar = new Map();
  if (!text) return jar;

  if (text.startsWith('[') || text.startsWith('{')) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('That looks like JSON but could not be parsed.');
    }
    if (Array.isArray(data)) {
      for (const c of data) {
        if (!c || typeof c.name !== 'string' || c.value == null) continue;
        if (c.domain && !X_DOMAIN.test(String(c.domain).replace(/^\./, ''))) continue;
        jar.set(c.name, String(c.value));
      }
    } else if (data && typeof data === 'object') {
      for (const [k, v] of Object.entries(data)) if (v != null && typeof v !== 'object') jar.set(k, String(v));
    }
    return jar;
  }

  const lines = text.split(/\r?\n/).filter((l) => l.trim() && !l.startsWith('# '));
  const tabbed = lines.filter((l) => l.split('\t').length >= 7);
  if (tabbed.length) {
    for (const line of tabbed) {
      const parts = line.split('\t');
      const domain = parts[0].replace(/^#HttpOnly_/, '').replace(/^\./, '');
      if (!X_DOMAIN.test(domain)) continue;
      jar.set(parts[5], parts.slice(6).join('\t').trim());
    }
    return jar;
  }

  for (const pair of text.replace(/^cookie:\s*/i, '').split(/;\s*/)) {
    const eq = pair.indexOf('=');
    if (eq > 0) jar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
  }
  return jar;
}

export class Session {
  constructor({ dataDir, root, env = process.env, log = () => {} }) {
    this.file = path.join(dataDir, 'session.json');
    this.dataDir = dataDir;
    this.log = log;
    this.jar = new Map();
    this.source = null;
    this.#load(root, env);
  }

  #load(root, env) {
    const candidates = [
      ['environment (X_COOKIES)', () => env.X_COOKIES],
      ['environment (X_AUTH_TOKEN)', () =>
        env.X_AUTH_TOKEN ? `auth_token=${env.X_AUTH_TOKEN}${env.X_CT0 ? `; ct0=${env.X_CT0}` : ''}` : null],
      ['saved session', () => readIfExists(this.file, (t) => JSON.parse(t).cookies)],
      ['cookies.json', () => readIfExists(path.join(root, 'cookies.json'))],
      ['cookies.txt', () => readIfExists(path.join(root, 'cookies.txt'))],
    ];
    for (const [label, get] of candidates) {
      let raw;
      try {
        raw = get();
      } catch (err) {
        this.log(`session: could not read ${label}: ${err.message}`);
        continue;
      }
      if (!raw) continue;
      const jar = typeof raw === 'object' ? new Map(Object.entries(raw)) : parseCookies(raw);
      if (jar.get('auth_token')) {
        this.jar = jar;
        this.source = label;
        return;
      }
    }
  }

  get active() {
    return Boolean(this.jar.get('auth_token'));
  }

  get ct0() {
    return this.jar.get('ct0') || '';
  }

  get userId() {
    const twid = decodeURIComponent(this.jar.get('twid') || '');
    const m = /u=(\d+)/.exec(twid);
    return m ? m[1] : null;
  }

  header() {
    return [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  replace(input) {
    const jar = parseCookies(input);
    if (!jar.get('auth_token')) throw new Error('No auth_token cookie found. Export the cookies while logged in to x.com.');
    this.jar = jar;
    this.source = 'saved session';
    this.persist();
  }

  clear() {
    this.jar = new Map();
    this.source = null;
    try {
      fs.rmSync(this.file, { force: true });
    } catch {}
  }

  // X rotates ct0 (and sometimes other cookies) via Set-Cookie.
  absorb(setCookies) {
    let changed = false;
    for (const line of setCookies || []) {
      const [pair] = line.split(';');
      const eq = pair.indexOf('=');
      if (eq <= 0) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!['ct0', 'auth_token', 'twid', 'kdt', 'att'].includes(name)) continue;
      if (!value || /max-age=0|expires=thu, 01 jan 1970/i.test(line)) continue;
      if (this.jar.get(name) !== value) {
        this.jar.set(name, value);
        changed = true;
      }
    }
    if (changed && this.active) this.persist();
  }

  persist() {
    fs.mkdirSync(this.dataDir, { recursive: true });
    const body = JSON.stringify({ savedAt: new Date().toISOString(), cookies: Object.fromEntries(this.jar) }, null, 2);
    fs.writeFileSync(this.file, body + '\n', { mode: 0o600 });
  }
}

function readIfExists(file, transform = (t) => t) {
  if (!fs.existsSync(file)) return null;
  return transform(fs.readFileSync(file, 'utf8'));
}
