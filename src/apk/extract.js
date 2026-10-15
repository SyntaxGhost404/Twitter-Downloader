// Pulls the icon set and the Chirp typeface out of the X Android package
// that lives in the repository root, and writes them to public/generated/.
// Nothing extracted here is committed; the folder is rebuilt on demand.

import fs from 'node:fs';
import path from 'node:path';
import { ZipArchive } from './zip.js';
import { parseAxml } from './axml.js';
import { vectorToSymbol } from './vector.js';

// sprite id -> [drawable name, mode]
export const ICONS = {
  reply: ['ic_vector_reply_stroke'],
  repost: ['ic_vector_retweet_stroke'],
  like: ['ic_vector_heart_stroke'],
  'like-fill': ['ic_vector_heart'],
  views: ['ic_vector_bar_chart'],
  bookmark: ['ic_vector_bookmark_stroke'],
  'bookmark-fill': ['ic_vector_bookmark'],
  share: ['ic_vector_share_stroke'],
  more: ['ic_vector_more'],
  back: ['ic_vector_arrow_left'],
  close: ['ic_vector_close'],
  download: ['ic_vector_arrow_inbox'],
  copy: ['ic_vector_copy_stroke'],
  link: ['ic_vector_link'],
  search: ['ic_vector_search_stroke'],
  calendar: ['ic_vector_calendar'],
  location: ['ic_vector_location_stroke'],
  balloon: ['ic_vector_balloon_stroke'],
  play: ['ic_vector_play'],
  pause: ['ic_vector_pause'],
  sound: ['ic_vector_sound'],
  'sound-off': ['ic_vector_sound_off'],
  expand: ['ic_vector_media_expand'],
  collapse: ['ic_vector_media_collapse'],
  settings: ['ic_vector_settings_stroke'],
  'settings-fill': ['ic_vector_settings'],
  home: ['ic_vector_home_stroke'],
  'home-fill': ['ic_vector_home'],
  photo: ['ic_vector_photo_stroke'],
  video: ['ic_vector_video_stroke'],
  grid: ['ic_vector_grid_stroke'],
  history: ['ic_vector_history'],
  check: ['ic_vector_checkmark'],
  'check-circle': ['ic_vector_checkmark_circle_fill'],
  lock: ['ic_vector_lock'],
  gif: ['ic_vector_gif_pill'],
  collection: ['ic_vector_image_collection'],
  quote: ['ic_vector_quote_stroke'],
  trash: ['ic_vector_trashcan_stroke'],
  plus: ['ic_vector_plus'],
  'chevron-down': ['ic_vector_chevron_down'],
  'chevron-right': ['ic_vector_chevron_right'],
  'chevron-left': ['ic_vector_chevron_left'],
  error: ['ic_vector_error_circle'],
  info: ['ic_vector_information_circle'],
  'eye-off': ['ic_vector_eye_off'],
  speed: ['ic_vector_media_playback_speed'],
  x: ['ic_vector_x'],
  globe: ['ic_vector_globe_stroke'],
  sparkle: ['ic_vector_sparkle_stroke'],
  'arrow-up-right': ['ic_vector_arrow_up_right'],
  reload: ['ic_vector_reload'],
  pin: ['ic_vector_pin_stroke'],
  notes: ['ic_vector_birdwatch_flag'],
  'text-size': ['ic_vector_text_size'],
  paintbrush: ['ic_vector_paintbrush_stroke'],
  key: ['ic_vector_key_stroke'],
  moon: ['ic_vector_moon_stroke'],
  screenshot: ['ic_vector_screenshot'],
  'forward-10': ['ic_vector_skip_forward_10s'],
  'rewind-10': ['ic_vector_skip_rewind_10s'],
  photos: ['ic_vector_photos_stroke'],
  person: ['ic_vector_person_stroke'],
  people: ['ic_vector_people_stroke'],
  film: ['ic_vector_film'],
  article: ['ic_vector_article'],
  'verified-shape': ['ic_vector_verified'],
  'verified-blue': ['ic_vector_verified_blue', 'color'],
  'verified-gold': ['ic_vector_verified_business', 'color'],
  'verified-gov': ['ic_vector_verified_government'],
};

export const FONTS = {
  'chirp-regular.otf': 'res/font/chirp_regular_400.otf',
  'chirp-medium.otf': 'res/font/chirp_medium_500.otf',
  'chirp-bold.otf': 'res/font/chirp_bold_700.otf',
  'chirp-heavy.otf': 'res/font/chirp_heavy_800.otf',
};

const PACKAGE_EXT = /\.(apks|xapk|apkm|apk)$/i;

export function isLfsPointer(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const head = Buffer.alloc(64);
    fs.readSync(fd, head, 0, 64, 0);
    return head.toString('latin1').startsWith('version https://git-lfs');
  } finally {
    fs.closeSync(fd);
  }
}

export function findPackage(dir) {
  if (process.env.APK_PATH) return path.resolve(process.env.APK_PATH);
  const files = fs.readdirSync(dir).filter((f) => PACKAGE_EXT.test(f)).sort();
  // prefer split bundles (they contain base.apk) over a lone .apk
  files.sort((a, b) => Number(/\.apk$/i.test(a)) - Number(/\.apk$/i.test(b)));
  return files.length ? path.join(dir, files[0]) : null;
}

function drawableIndex(pkg) {
  const index = new Map();
  const names = pkg.names().filter((n) => /^res\/drawable[^/]*\/[^/]+\.xml$/.test(n));
  // plain res/drawable/ wins over qualified folders
  names.sort((a, b) => Number(!a.startsWith('res/drawable/')) - Number(!b.startsWith('res/drawable/')));
  for (const n of names) {
    const base = n.slice(n.lastIndexOf('/') + 1, -4);
    if (!index.has(base)) index.set(base, n);
  }
  return index;
}

// aapt2 compiles inline attributes into "$<parent>__<n>" drawables and hands
// out their ids in document order, so the n-th distinct reference is __n.
function refResolver(tree, name, pkg, index) {
  const order = [];
  (function walk(el) {
    for (const v of Object.values(el.attrs)) {
      if (typeof v === 'string' && v.startsWith('@') && !order.includes(v)) order.push(v);
    }
    el.children.forEach(walk);
  })(tree);
  return (ref) => {
    const k = order.indexOf(ref);
    const entry = k >= 0 && index.get(`$${name}__${k}`);
    return entry ? parseAxml(pkg.read(entry)) : null;
  };
}

function appInfo(pkg) {
  try {
    const m = parseAxml(pkg.read('AndroidManifest.xml'));
    return { package: m.attrs.package, versionName: m.attrs.versionName, versionCode: m.attrs.versionCode };
  } catch {
    return {};
  }
}

export function extractAssets({ source, outDir, log = () => {} }) {
  const started = Date.now();
  let pkg = new ZipArchive(fs.readFileSync(source));
  if (pkg.has('base.apk')) pkg = new ZipArchive(pkg.read('base.apk'));
  const index = drawableIndex(pkg);

  const symbols = [];
  const missing = [];
  for (const [id, [drawable, mode = 'mono']] of Object.entries(ICONS)) {
    const entry = index.get(drawable);
    if (!entry) { missing.push(id); continue; }
    try {
      const tree = parseAxml(pkg.read(entry));
      symbols.push(vectorToSymbol(tree, id, mode, refResolver(tree, drawable, pkg, index)));
    } catch (err) {
      log(`  skipped ${id}: ${err.message}`);
      missing.push(id);
    }
  }

  fs.mkdirSync(path.join(outDir, 'fonts'), { recursive: true });
  const sprite = `<svg xmlns="http://www.w3.org/2000/svg">${symbols.join('')}</svg>\n`;
  fs.writeFileSync(path.join(outDir, 'icons.svg'), sprite);

  const fonts = [];
  for (const [file, entry] of Object.entries(FONTS)) {
    if (!pkg.has(entry)) continue;
    fs.writeFileSync(path.join(outDir, 'fonts', file), pkg.read(entry));
    fonts.push(file);
  }

  const stat = fs.statSync(source);
  const meta = {
    source: path.basename(source),
    sourceSize: stat.size,
    app: appInfo(pkg),
    icons: symbols.length,
    missing,
    fonts,
    generatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 2) + '\n');
  log(`extracted ${symbols.length} icons and ${fonts.length} fonts in ${Date.now() - started} ms`);
  return meta;
}

export function assetsAreCurrent(source, outDir) {
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(outDir, 'meta.json'), 'utf8'));
    return meta.source === path.basename(source) && meta.sourceSize === fs.statSync(source).size;
  } catch {
    return false;
  }
}

// Returns { status: 'ready' | 'extracted' | 'missing' | 'pointer' | 'failed', ... }
export function ensureAssets({ root, outDir, force = false, log = () => {} }) {
  const source = findPackage(root);
  if (!source || !fs.existsSync(source)) return { status: 'missing' };
  if (isLfsPointer(source)) return { status: 'pointer', source };
  if (!force && assetsAreCurrent(source, outDir)) return { status: 'ready', source };
  try {
    log(`reading ${path.basename(source)} ...`);
    return { status: 'extracted', source, meta: extractAssets({ source, outDir, log }) };
  } catch (err) {
    return { status: 'failed', source, error: err.message };
  }
}
