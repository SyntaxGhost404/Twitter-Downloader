// Renders post text with entities (links, mentions, hashtags, cashtags and
// the bold/italic ranges long posts carry) into safe HTML.

import { escape, raw } from './dom.js';

const X_POST = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15}|i(?:\/web)?)\/status\/(\d+)/i;
const X_PROFILE = /^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/?$/i;

function internalHref(url) {
  const post = X_POST.exec(url);
  if (post) return `/${post[1] === 'i' || post[1] === 'i/web' ? 'i' : post[1]}/status/${post[2]}`;
  const profile = X_PROFILE.exec(url);
  if (profile && !['home', 'explore', 'search', 'i', 'settings'].includes(profile[1].toLowerCase())) return `/${profile[1]}`;
  return null;
}

function linkFor(e) {
  switch (e.type) {
    case 'mention':
      return { href: `/${e.screenName}`, internal: true };
    case 'hashtag':
      return { href: `https://x.com/hashtag/${encodeURIComponent(e.tag)}` };
    case 'cashtag':
      return { href: `https://x.com/search?q=%24${encodeURIComponent(e.tag)}` };
    case 'url': {
      const inside = internalHref(e.url);
      return inside ? { href: inside, internal: true, text: e.display } : { href: e.url, text: e.display };
    }
    default:
      return null;
  }
}

function anchor(link, inner) {
  const attrs = link.internal
    ? `href="${escape(link.href)}"`
    : `href="${escape(link.href)}" target="_blank" rel="noopener noreferrer nofollow"`;
  return `<a ${attrs}>${inner}</a>`;
}

export function richText(text, entities = []) {
  const chars = Array.from(String(text ?? '').replace(/\s+$/u, ''));
  const links = entities.filter((e) => e.type !== 'style' && e.start < chars.length);
  const styles = entities.filter((e) => e.type === 'style');
  const cuts = new Set([0, chars.length]);
  for (const e of [...links, ...styles]) {
    cuts.add(Math.max(0, Math.min(chars.length, e.start)));
    cuts.add(Math.max(0, Math.min(chars.length, e.end)));
  }
  const points = [...cuts].sort((a, b) => a - b);

  let out = '';
  let open = null; // { entity, link, buffer }
  const flush = () => {
    if (!open) return;
    out += anchor(open.link, open.link.text ? escape(open.link.text) : open.buffer);
    open = null;
  };

  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    if (a === b) continue;
    let seg = escape(chars.slice(a, b).join(''));
    const st = styles.filter((s) => s.start <= a && s.end >= b).flatMap((s) => s.styles);
    if (st.includes('italic')) seg = `<i>${seg}</i>`;
    if (st.includes('bold')) seg = `<b>${seg}</b>`;
    const ent = links.find((e) => e.start <= a && e.end >= b);
    if (ent && open?.entity === ent) {
      open.buffer += seg;
    } else {
      flush();
      if (ent) {
        const link = linkFor(ent);
        if (link) open = { entity: ent, link, buffer: seg };
        else out += seg;
      } else {
        out += seg;
      }
    }
  }
  flush();
  return raw(out);
}

// Bios only carry entities for t.co links; mentions and hashtags are plain
// text, so link those up by pattern like the apps do.
export function bioText(text, entities = []) {
  const chars = Array.from(String(text ?? ''));
  const all = [...entities];
  const plain = chars.join('');
  const re = /(^|[^\w@#])([@#])(\w{1,50})/gu;
  let m;
  while ((m = re.exec(plain))) {
    const startUnits = m.index + m[1].length;
    const start = Array.from(plain.slice(0, startUnits)).length;
    const end = start + 1 + Array.from(m[3]).length;
    if (all.some((e) => e.start < end && e.end > start)) continue;
    if (m[2] === '@' && m[3].length <= 15) all.push({ type: 'mention', start, end, screenName: m[3] });
    if (m[2] === '#' && /\D/.test(m[3])) all.push({ type: 'hashtag', start, end, tag: m[3] });
  }
  return richText(plain, all.sort((a, b) => a.start - b.start));
}

export function plainText(text, entities = []) {
  // text for copying: expand t.co links to their real destination
  const chars = Array.from(String(text ?? ''));
  let out = '';
  let pos = 0;
  for (const e of [...entities].filter((x) => x.type === 'url').sort((a, b) => a.start - b.start)) {
    out += chars.slice(pos, e.start).join('') + e.url;
    pos = e.end;
  }
  return (out + chars.slice(pos).join('')).trim();
}
