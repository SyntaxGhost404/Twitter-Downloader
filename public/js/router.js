// History-API router. Each history entry gets its own page container; the
// last few are kept alive so Back restores scroll position and loaded
// content instantly, the way the native app does.

import { handlePopForOverlay } from './components/overlay.js';

const routes = [];
const cache = new Map();
const KEEP = 6;
let current = null;
let viewEl = null;
let onChange = () => {};

export function route(pattern, load) {
  const keys = [];
  const re = new RegExp(
    '^' + pattern.replace(/\/:(\w+)(\?)?/g, (_, k, opt) => (keys.push(k), opt ? '(?:/([^/]+))?' : '/([^/]+)')) + '/?$',
  );
  routes.push({ re, keys, load });
}

function match(pathname) {
  for (const r of routes) {
    const m = r.re.exec(pathname);
    if (m) {
      const params = {};
      r.keys.forEach((k, i) => {
        if (m[i + 1] != null) params[k] = decodeURIComponent(m[i + 1]);
      });
      return { route: r, params };
    }
  }
  return null;
}

const newKey = () => Math.random().toString(36).slice(2, 10);

function evict() {
  while (cache.size > KEEP) {
    const [key, entry] = cache.entries().next().value;
    cache.delete(key);
    entry.view?.destroy?.();
  }
}

async function show(url, key, { restore = false } = {}) {
  const u = new URL(url, location.origin);
  if (current) {
    current.scrollY = window.scrollY;
    current.view?.suspend?.();
    current.container.remove();
    cache.delete(current.key);
    cache.set(current.key, current);
    evict();
  }

  const cached = restore && cache.get(key);
  if (cached && cached.path === u.pathname + u.search) {
    cache.delete(key);
    current = cached;
    viewEl.append(cached.container);
    cached.view?.resume?.();
    window.scrollTo(0, cached.scrollY || 0);
    onChange(u, cached);
    return;
  }

  const container = document.createElement('div');
  container.className = 'page';
  viewEl.append(container);
  const entry = { key, path: u.pathname + u.search, container, view: null, scrollY: 0 };
  current = entry;
  window.scrollTo(0, 0);
  onChange(u, entry);

  const found = match(u.pathname);
  const loader = found ? found.route.load : routes.notFound;
  try {
    const mod = await loader();
    if (current !== entry) return; // navigated away while loading
    entry.view = (await mod.mount(container, found?.params || {}, { url: u, key })) || null;
  } catch (err) {
    console.error(err);
    container.innerHTML = '<div class="error-page"><h2>Something went wrong</h2><p>Try reloading the page.</p><a class="btn btn-primary" href="/">Go home</a></div>';
  }
}

export function navigate(to, { replace = false } = {}) {
  const u = new URL(to, location.origin);
  if (u.origin !== location.origin) {
    location.href = u.href;
    return;
  }
  if (!replace && u.pathname + u.search === location.pathname + location.search && !u.hash) {
    // same page: just scroll to top, like tapping the active tab
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  const key = newKey();
  const depth = history.state?.depth || 0;
  const state = { key, depth: replace ? depth : depth + 1 };
  if (replace) history.replaceState(state, '', u.pathname + u.search + u.hash);
  else history.pushState(state, '', u.pathname + u.search + u.hash);
  if (replace && current) {
    // a replaced entry should not come back from the cache
    current.view?.destroy?.();
    current.container.remove();
    current = null;
  }
  show(u.href, key);
}

export function start(target, { notFound, change }) {
  viewEl = target;
  routes.notFound = notFound;
  onChange = change || onChange;
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

  const key = history.state?.key || newKey();
  history.replaceState({ ...(history.state || {}), key, overlay: undefined }, '');
  show(location.href, key);

  window.addEventListener('popstate', (e) => {
    if (handlePopForOverlay()) return;
    const k = e.state?.key || newKey();
    show(location.href, k, { restore: true });
  });

  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest('a[href]');
    if (!a || a.target === '_blank' || a.hasAttribute('download') || a.dataset.native != null) return;
    const u = new URL(a.href, location.origin);
    if (u.origin !== location.origin || u.pathname.startsWith('/api/')) return;
    e.preventDefault();
    navigate(u.pathname + u.search + u.hash);
  });
}

export function currentEntry() {
  return current;
}

// Fix up the address bar (e.g. canonical @handle) without re-rendering.
export function rewrite(path) {
  history.replaceState(history.state, '', path);
  if (current) current.path = new URL(path, location.origin).pathname + new URL(path, location.origin).search;
}

// Back inside the app when we can, otherwise to the home screen.
export function goBack(fallback = '/') {
  if ((history.state?.depth || 0) > 0) history.back();
  else navigate(fallback, { replace: true });
}
