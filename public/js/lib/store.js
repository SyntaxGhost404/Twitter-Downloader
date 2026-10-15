// Preferences, recently viewed items and the download log, kept in
// localStorage. Every store emits 'change' so views can re-render.

const PREFIX = 'snag.';

function read(key, fallback) {
  try {
    const v = localStorage.getItem(PREFIX + key);
    return v == null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // storage full or blocked (private mode); the app still works
  }
}

class Emitter extends EventTarget {
  emit() {
    this.dispatchEvent(new Event('change'));
  }
  subscribe(fn) {
    this.addEventListener('change', fn);
    return () => this.removeEventListener('change', fn);
  }
}

export const SCALES = [0.875, 0.9375, 1, 1.0625, 1.125];

const DEFAULTS = {
  theme: 'dark',
  accent: 'blue',
  scale: 2,
  filename: '{user}_{id}_{n}',
  quality: 'best',
  sensitive: 'blur',
  autoplayGifs: true,
  defaultTab: 'media',
};

class Settings extends Emitter {
  constructor() {
    super();
    this.values = { ...DEFAULTS, ...read('settings', {}) };
  }
  get(key) {
    return this.values[key];
  }
  set(key, value) {
    this.values[key] = value;
    write('settings', this.values);
    this.emit();
  }
  reset() {
    this.values = { ...DEFAULTS };
    write('settings', this.values);
    this.emit();
  }
}

class LogList extends Emitter {
  constructor(key, max) {
    super();
    this.key = key;
    this.max = max;
    this.items = read(key, []);
  }
  all() {
    return this.items;
  }
  add(item, dedupeKey = 'key') {
    this.items = [item, ...this.items.filter((x) => x[dedupeKey] !== item[dedupeKey])].slice(0, this.max);
    write(this.key, this.items);
    this.emit();
  }
  remove(value, field = 'key') {
    this.items = this.items.filter((x) => x[field] !== value);
    write(this.key, this.items);
    this.emit();
  }
  clear() {
    this.items = [];
    write(this.key, this.items);
    this.emit();
  }
}

export const settings = new Settings();
export const history = new LogList('history', 60);
export const downloads = new LogList('downloads', 300);
export const searches = new LogList('searches', 12);

export function applyAppearance() {
  const root = document.documentElement;
  root.dataset.theme = settings.get('theme');
  root.dataset.accent = settings.get('accent');
  root.style.setProperty('--scale', SCALES[settings.get('scale')] ?? 1);
  const bg = { dark: '#030303', dim: '#15202b', light: '#ffffff' }[settings.get('theme')] || '#030303';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', bg);
}

export function rememberPost(post) {
  if (!post?.id || post.tombstone) return;
  history.add({
    key: `post:${post.id}`,
    kind: 'post',
    at: Date.now(),
    id: post.id,
    screenName: post.author?.screenName,
    name: post.author?.name,
    avatar: post.author?.avatar,
    avatarShape: post.author?.avatarShape,
    verified: post.author?.verified,
    text: post.text?.slice(0, 160) || '',
    createdAt: post.createdAt,
    thumbs: post.media.slice(0, 2).map((m) => m.thumb),
    count: post.media.length,
  });
}

export function rememberUser(user) {
  if (!user?.screenName) return;
  history.add({
    key: `user:${user.id}`,
    kind: 'user',
    at: Date.now(),
    id: user.id,
    screenName: user.screenName,
    name: user.name,
    avatar: user.avatar,
    avatarShape: user.avatarShape,
    verified: user.verified,
    mediaCount: user.mediaCount,
  });
}
