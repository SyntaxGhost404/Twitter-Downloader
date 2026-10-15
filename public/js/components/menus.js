// Action sheets for posts and media, plus the delegated click handling that
// every view with posts in it shares.

import { openSheet } from './sheet.js';
import { registry } from './post.js';
import { navigate } from '../router.js';
import { api } from '../api.js';
import { plainText } from '../lib/text.js';
import { bytes, resolution, label } from '../lib/format.js';
import {
  downloadMedia,
  downloadPost,
  downloadGif,
  copyText,
  copyImage,
  shareMedia,
  shareLink,
  canShareFiles,
  sizeOf,
} from '../lib/download.js';

let features = { gif: false };
export function setFeatures(f) {
  features = { ...features, ...f };
}

const xLink = (post) => `https://x.com/${post.author.screenName}/status/${post.id}`;

export function postMenu(post) {
  const n = post.media.length;
  openSheet({
    title: 'Post',
    subtitle: `@${post.author.screenName}`,
    items: [
      ...(n
        ? [{ icon: 'download', label: n > 1 ? `Download all ${n} as ZIP` : `Download ${label(post.media[0]).toLowerCase()}`, onSelect: () => downloadPost(post) }]
        : []),
      ...(post.text ? [{ icon: 'copy', label: 'Copy text', onSelect: () => copyText(plainText(post.text, post.entities), 'Text copied') }] : []),
      { icon: 'link', label: 'Copy link to post', onSelect: () => copyText(xLink(post), 'Link copied') },
      ...(n
        ? [{
            icon: 'photos',
            label: 'Copy media links',
            hint: 'Direct links to the original files',
            onSelect: () => copyText(post.media.map((m) => (m.type === 'photo' ? m.url : m.variants?.[0]?.url || m.url)).join('\n'), `${n} ${n === 1 ? 'link' : 'links'} copied`),
          }]
        : []),
      'sep',
      { icon: 'person', label: `View @${post.author.screenName}`, onSelect: () => navigate(`/${post.author.screenName}`) },
      { icon: 'x', label: 'Open on X', href: xLink(post), external: true },
    ],
  });
}

export function shareMenu(post) {
  openSheet({
    title: 'Share post',
    items: [
      { icon: 'link', label: 'Copy link', onSelect: () => copyText(xLink(post), 'Link copied') },
      {
        icon: 'globe',
        label: 'Copy embed-friendly link',
        hint: 'fixupx.com, previews nicely in chat apps',
        onSelect: () => copyText(`https://fixupx.com/${post.author.screenName}/status/${post.id}`, 'Link copied'),
      },
      ...(navigator.share ? [{ icon: 'share', label: 'Share via…', onSelect: () => shareLink(xLink(post), `Post by @${post.author.screenName}`) }] : []),
      ...(post.media.length ? ['sep', { icon: 'download', label: 'Download media', onSelect: () => downloadPost(post) }] : []),
    ],
  });
}

export async function mediaMenu(post, index, { inViewer = false } = {}) {
  const m = post.media[index];
  const items = [];
  if (m.type === 'photo') {
    items.push({ icon: 'download', label: 'Download original', hint: m.width ? `${m.width} × ${m.height} · ${m.ext.toUpperCase()}` : null, onSelect: () => downloadMedia(post, index) });
    items.push({ icon: 'copy', label: 'Copy image', onSelect: () => copyImage(m.url) });
  } else {
    for (const v of m.variants || []) {
      items.push({
        icon: m.type === 'gif' ? 'film' : 'video',
        label: m.type === 'gif' ? 'Download MP4' : `Download ${resolution(v) || 'video'}`,
        hint: [v.width && v.height ? `${v.width} × ${v.height}` : null, v.bitrate ? `${Math.round(v.bitrate / 1000)} kbps` : null].filter(Boolean).join(' · '),
        variant: v,
        onSelect: () => downloadMedia(post, index, { variant: v }),
      });
    }
    if (m.type === 'gif' && features.gif) {
      items.push({ icon: 'gif', label: 'Download as GIF', hint: 'Converted on the server', onSelect: () => downloadGif(post, index) });
    }
    items.push({ icon: 'link', label: 'Copy video link', onSelect: () => copyText(m.variants?.[0]?.url || m.url, 'Video link copied') });
  }
  if (canShareFiles()) items.push({ icon: 'share', label: 'Share file…', hint: 'Save to Photos or send to an app', onSelect: () => shareMedia(post, index) });
  items.push('sep');
  const original = m.type === 'photo' ? m.url : m.variants?.[0]?.url;
  if (original) items.push({ icon: 'arrow-up-right', label: 'Open original', href: original, external: true });
  if (!inViewer) items.push({ icon: 'photo', label: 'View full screen', onSelect: () => import('./viewer.js').then(({ openViewer }) => openViewer(post, index)) });
  items.push({ icon: 'x', label: 'Open post on X', href: xLink(post), external: true });

  const close = openSheet({ title: `${label(m)} ${post.media.length > 1 ? `${index + 1} of ${post.media.length}` : ''}`.trim(), subtitle: `@${post.author.screenName}`, items });

  // fill in file sizes for the quality options as they arrive
  items.forEach((it, i) => {
    if (!it.variant) return;
    sizeOf(it.variant.url).then((b) => {
      const row = close.panel?.querySelector(`[data-i="${i}"]`);
      if (!row || !b) return;
      const end = document.createElement('span');
      end.className = 'end';
      end.textContent = bytes(b);
      row.append(end);
    });
  });
  return close;
}

// ------------------------------------------------------------ delegation

const INTERACTIVE = 'a, button, input, textarea, select, video, .tile, .quote, .card, [data-act="view"], [data-act="reveal"]';

export function wirePosts(root, { gridItems } = {}) {
  const onClick = (e) => {
    const target = e.target.closest('[data-act]');
    if (!target || !root.contains(target)) return;
    const actName = target.dataset.act;
    const post = registry.get(target.dataset.post || target.closest('[data-post]')?.dataset.post);

    switch (actName) {
      case 'open': {
        // whole-row click: ignore if it came from something interactive inside
        const inner = e.target.closest(INTERACTIVE);
        if (inner && inner !== target && target.contains(inner)) return;
        if (window.getSelection()?.toString()) return;
        e.preventDefault();
        navigate(target.dataset.href);
        return;
      }
      case 'view': {
        e.preventDefault();
        e.stopPropagation();
        if (!post) return;
        if (target.closest('.is-sensitive')) return;
        const index = Number(target.dataset.i) || 0;
        import('./viewer.js').then(({ openViewer }) => openViewer(post, index, { items: gridItems?.() }));
        return;
      }
      case 'dl':
        e.preventDefault();
        e.stopPropagation();
        if (post) {
          if (e.shiftKey || e.altKey) mediaMenu(post, Number(target.dataset.i) || 0);
          else downloadMedia(post, Number(target.dataset.i) || 0);
        }
        return;
      case 'dl-post':
        e.preventDefault();
        if (post) downloadPost(post);
        return;
      case 'share':
        e.preventDefault();
        if (post) shareMenu(post);
        return;
      case 'post-menu':
        e.preventDefault();
        if (post) postMenu(post);
        return;
      case 'reveal': {
        e.preventDefault();
        e.stopPropagation();
        const box = target.closest('.media');
        box?.classList.remove('is-sensitive');
        target.closest('.sensitive-cover')?.remove();
        return;
      }
      default:
    }
  };
  const onKey = (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const t = e.target.closest?.('.tile[data-act="view"]');
    if (t) {
      e.preventDefault();
      t.click();
    }
  };
  // long-press / right-click on a tile opens the media menu
  const onContext = (e) => {
    const t = e.target.closest('.tile[data-act="view"]');
    if (!t || !root.contains(t)) return;
    const post = registry.get(t.dataset.post);
    if (!post) return;
    e.preventDefault();
    mediaMenu(post, Number(t.dataset.i) || 0);
  };
  root.addEventListener('click', onClick);
  root.addEventListener('keydown', onKey);
  root.addEventListener('contextmenu', onContext);
  return () => {
    root.removeEventListener('click', onClick);
    root.removeEventListener('keydown', onKey);
    root.removeEventListener('contextmenu', onContext);
  };
}

export async function loadFeatures() {
  try {
    const s = await api.status();
    setFeatures(s.features || {});
    return s;
  } catch {
    return null;
  }
}
