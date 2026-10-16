// Everything that moves bytes to the user: downloads (through the server so
// files get proper names), ZIP bundles, clipboard copies and the share sheet.

import { api, mediaProxy, gifUrl } from '../api.js';
import { settings, downloads } from './store.js';
import { stamp, resolution, bytes } from './format.js';
import { toast, toastError } from '../components/toast.js';

const clean = (s) => String(s ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').trim();

export function fileName(post, media, index, { ext, variant } = {}) {
  if (media?.filename) return clean(media.filename);
  const { date, time } = stamp(post?.createdAt);
  const total = post?.media?.length || 1;
  const tokens = {
    user: post?.author?.screenName || 'x',
    name: post?.author?.name || post?.author?.screenName || 'x',
    id: post?.id || 'post',
    n: String(index + 1),
    total: String(total),
    date,
    time,
    type: media?.type || 'media',
    media: media?.id || '',
    res: variant ? resolution(variant) : media?.width && media?.height ? `${media.width}x${media.height}` : '',
  };
  let base = settings.get('filename') || '{user}_{id}_{n}';
  base = base.replace(/\{(\w+)\}/g, (m, k) => (k in tokens ? tokens[k] : m));
  // drop the index when a post only has one item and the template ends with it
  if (total === 1) base = base.replace(/[_\- ]1$/, '');
  base = clean(base).replace(/_{2,}/g, '_').replace(/^[_\s.]+|[_\s.]+$/g, '') || `${tokens.user}_${tokens.id}`;
  return `${base}.${ext || media?.ext || 'jpg'}`;
}

function clickLink(href, name) {
  const a = document.createElement('a');
  a.href = href;
  if (name) a.download = name;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
}

function log(entry) {
  downloads.add({ key: `${entry.url}|${entry.name}`, at: Date.now(), ...entry });
  const dot = document.querySelector('.tabbar-dot');
  if (dot && location.pathname !== '/downloads') dot.hidden = false;
}

// Variants arrive sorted best-first; honour the quality preference.
export function pickVariant(media) {
  const list = media?.variants || [];
  if (!list.length) return null;
  const pref = settings.get('quality');
  if (pref === 'small') return list[list.length - 1];
  if (pref === '720') return list.find((v) => !v.width || Math.min(v.width, v.height) <= 720) || list[list.length - 1];
  return list[0];
}

// What the server knows about a file, { bytes, missing }, cached per URL.
const probes = new Map();
function probe(url) {
  if (!probes.has(url)) probes.set(url, api.mediaSize(url).catch(() => ({ bytes: null })));
  return probes.get(url);
}

export const sizeOf = (url) => probe(url).then((r) => r.bytes || null);

const NOUN = { photo: 'photo', video: 'video', gif: 'GIF' };

// A single file goes straight to the browser's download manager, so the page
// never sees it finish. Check the file first (briefly, so the tap still counts
// as the gesture that started the download), then say what is on its way.
async function saveFile({ url, name, kind }) {
  const noun = NOUN[kind] || 'file';
  const t = toast(`Preparing ${noun}…`, { progress: true });
  const wait = new Promise((resolve) => setTimeout(resolve, 2500, { bytes: null }));
  const { bytes: size, missing } = await Promise.race([probe(url), wait]);
  if (missing) {
    t.dismiss();
    toastError(`That ${noun} is no longer available on X.`);
    return false;
  }
  clickLink(mediaProxy(url, name), name);
  t.done(`Downloading ${noun}${size ? ` · ${bytes(size)}` : ''}`, { action: { label: 'Downloads', href: '/downloads' } });
  return true;
}

export async function downloadMedia(post, index, { variant, silent = false } = {}) {
  const media = post.media[index];
  if (!media) return;
  const v = variant || (media.type === 'photo' ? null : pickVariant(media));
  const url = v?.url || media.url;
  if (!url) {
    toastError('This media has no downloadable file.');
    return;
  }
  const name = fileName(post, media, index, { variant: v });
  if (silent) clickLink(mediaProxy(url, name), name);
  else if (!(await saveFile({ url, name, kind: media.type }))) return;
  log({
    name,
    url,
    kind: media.type,
    thumb: media.thumb,
    postId: post.id,
    screenName: post.author?.screenName,
    detail: v ? [resolution(v), media.type === 'gif' ? 'MP4' : null].filter(Boolean).join(' · ') : media.width ? `${media.width}×${media.height}` : '',
  });
}

function convertGif(source, name) {
  clickLink(gifUrl(source, name), name);
  toast('Converting to GIF. It will download in a moment.');
}

export function downloadGif(post, index) {
  const media = post.media[index];
  const source = media?.variants?.[0]?.url;
  if (!source) return;
  const name = fileName(post, media, index, { ext: 'gif' });
  convertGif(source, name);
  log({ name, url: source, kind: 'gif', thumb: media.thumb, postId: post.id, screenName: post.author?.screenName, detail: 'Converted from MP4', converted: true });
}

// "Download again" from the Downloads list. Converted GIFs only keep the MP4
// they were made from, so they go through the converter again.
const converted = (entry) => entry.converted || (entry.kind === 'gif' && /\.gif$/i.test(entry.name));

export const entryHref = (entry) => (converted(entry) ? gifUrl(entry.url, entry.name) : mediaProxy(entry.url, entry.name));

export function redownload(entry) {
  if (converted(entry)) return convertGif(entry.url, entry.name);
  return saveFile(entry);
}

export function downloadImage(url, name, extra = {}) {
  clickLink(mediaProxy(url, name), name);
  log({ name, url, kind: 'photo', thumb: extra.thumb || url, screenName: extra.screenName, detail: extra.detail || '' });
  toast('Saving image', { action: { label: 'Downloads', href: '/downloads' } });
}

// items: [{ post, index }]
export async function downloadZip(items, zipName) {
  const files = items.flatMap(({ post, index }) => {
    const media = post.media[index];
    const v = media.type === 'photo' ? null : pickVariant(media);
    const url = v?.url || media.url;
    return url ? [{ url, name: fileName(post, media, index, { variant: v }), date: post.createdAt }] : [];
  });
  if (!files.length) return;
  if (files.length === 1) {
    downloadMedia(items[0].post, items[0].index);
    return;
  }
  const t = toast(`Packing ${files.length} files…`, { progress: true });
  try {
    const { url } = await api.zip(zipName, files);
    clickLink(url, `${zipName}.zip`);
    t.done(`Downloading ${files.length} files as a ZIP`);
    log({ name: `${zipName}.zip`, url, kind: 'zip', thumb: items[0].post.media[items[0].index].thumb, postId: items[0].post.id, screenName: items[0].post.author?.screenName, detail: `${files.length} files`, zip: true });
  } catch (err) {
    t.dismiss();
    toastError(err.message || 'Could not build the ZIP.');
  }
}

export function downloadPost(post) {
  const items = post.media.map((_, index) => ({ post, index }));
  if (items.length === 1) return downloadMedia(post, 0);
  return downloadZip(items, `${post.author?.screenName || 'x'}_${post.id}`);
}

// ------------------------------------------------------------ clipboard

export async function copyText(text, message = 'Copied to clipboard') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    if (!ok) {
      toastError('Your browser blocked clipboard access.');
      return false;
    }
  }
  toast(message);
  return true;
}

async function toPng(blob) {
  if (blob.type === 'image/png') return blob;
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0);
  bitmap.close?.();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode failed'))), 'image/png'));
}

export async function copyImage(url) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
    return copyText(url, 'Image copying isn’t supported here, so the link was copied');
  }
  try {
    // Safari wants the ClipboardItem created synchronously inside the gesture
    const png = fetch(mediaProxy(url)).then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.blob();
    }).then(toPng);
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
    toast('Image copied to clipboard');
    return true;
  } catch {
    return copyText(url, 'Couldn’t copy the image, so the link was copied');
  }
}

// ------------------------------------------------------------ share

export const canShareFiles = () => typeof navigator.canShare === 'function' && typeof File === 'function';

export async function shareMedia(post, index) {
  const media = post.media[index];
  const v = media.type === 'photo' ? null : pickVariant(media);
  const url = v?.url || media.url;
  const name = fileName(post, media, index, { variant: v });
  const t = toast('Preparing file…', { progress: true });
  try {
    const res = await fetch(mediaProxy(url));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 0;
    const reader = res.body.getReader();
    const chunks = [];
    let got = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      got += value.length;
      if (total) t.update(`Preparing file… ${bytes(got)}`, got / total);
    }
    const type = media.type === 'photo' ? (media.ext === 'png' ? 'image/png' : 'image/jpeg') : 'video/mp4';
    const file = new File(chunks, name, { type });
    t.dismiss();
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: name });
    } else {
      downloadMedia(post, index, { variant: v });
    }
  } catch (err) {
    t.dismiss();
    if (err?.name !== 'AbortError') toastError('Couldn’t share that file.');
  }
}

export async function shareLink(url, title) {
  if (navigator.share) {
    try {
      await navigator.share({ url, title });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  copyText(url, 'Link copied to clipboard');
}
