// Post rendering: timeline rows, the focal post, media grids, quotes,
// link cards, polls and community notes.

import { html, icon } from '../lib/dom.js';
import { compact, relative, clock, longDate, fullStamp, duration, full } from '../lib/format.js';
import { richText } from '../lib/text.js';
import { settings } from '../lib/store.js';

// id -> post, so delegated handlers can find the data behind a click
export const registry = new Map();

export function remember(post) {
  if (!post?.id) return;
  registry.set(post.id, post);
  if (post.quote?.id && !post.quote.tombstone) registry.set(post.quote.id, post.quote);
}

export function sized(url, name) {
  return url ? url.replace(/([?&]name=)[^&]+/, `$1${name}`) : url;
}

// ------------------------------------------------------------ people

export function badges(user) {
  if (!user) return '';
  const v = user.verified;
  return html`${v === 'blue' ? html`<svg class="badge-verified" role="img" aria-label="Verified account"><use href="/icons.svg#verified-blue"/></svg>` : ''}${
    v === 'business' ? html`<svg class="badge-verified" role="img" aria-label="Verified organization"><use href="/icons.svg#verified-gold"/></svg>` : ''
  }${v === 'government' ? html`<svg class="badge-verified gov" role="img" aria-label="Government account"><use href="/icons.svg#verified-gov"/></svg>` : ''}${
    user.affiliation?.badge ? html`<img class="affiliate" src="${user.affiliation.badge}" alt="${user.affiliation.name}" title="${user.affiliation.name}">` : ''
  }${user.protected ? html`<svg class="badge-lock" role="img" aria-label="Protected account"><use href="/icons.svg#lock"/></svg>` : ''}`;
}

export function avatar(user, size = '', link = true) {
  const shape = user?.avatarShape === 'square' ? 'square' : '';
  const img = user?.avatar ? html`<img src="${user.avatar}" alt="" loading="lazy" decoding="async">` : '';
  if (!link || !user?.screenName) return html`<span class="avatar ${size} ${shape}">${img}</span>`;
  return html`<a class="avatar ${size} ${shape}" href="/${user.screenName}" aria-label="${user.name}">${img}</a>`;
}

export function nameBlock(user) {
  return html`<span class="name"><span>${user?.name || user?.screenName || 'Unknown'}</span>${badges(user)}</span>`;
}

// ------------------------------------------------------------ media

function singleRatio(m) {
  let r = m.aspect ? m.aspect[0] / m.aspect[1] : m.width && m.height ? m.width / m.height : 16 / 9;
  r = Math.min(Math.max(r, 0.8), 2);
  return Math.round(r * 1000) / 1000;
}

function tileBadges(m) {
  const items = [];
  if (m.type === 'gif') items.push('GIF');
  if (m.type === 'video' && m.duration) items.push(duration(m.duration));
  if (m.alt) items.push('ALT');
  if (!items.length) return '';
  return html`<div class="tile-badges">${items.map((t) => html`<span class="tile-badge">${t}</span>`)}</div>`;
}

function tile(post, m, i, count) {
  const single = count === 1;
  const src = single ? m.preview : m.thumb;
  const srcset = m.type === 'photo' && m.thumb
    ? `${sized(m.thumb, 'small')} 680w, ${sized(m.thumb, 'medium')} 1200w, ${sized(m.thumb, 'large')} 2048w`
    : '';
  const sizes = single ? '(min-width: 600px) 520px, 92vw' : '(min-width: 600px) 260px, 46vw';
  const label = m.type === 'video' ? 'Video' : m.type === 'gif' ? 'GIF' : m.alt || 'Image';
  const gifInline = m.type === 'gif' && settings.get('autoplayGifs') && m.variants?.length;
  // The tile itself takes pointer clicks. Keyboard and screen-reader users get
  // a real button laid over it, beside the download button rather than around it.
  return html`<div class="tile" data-act="view" data-post="${post.id}" data-i="${i}">
    ${gifInline
      ? html`<video class="gif" muted loop playsinline preload="none" poster="${m.poster || m.preview}" data-src="${m.variants[0].url}" aria-hidden="true"></video>`
      : html`<img class="loading" src="${src}" ${srcset ? html`srcset="${srcset}" sizes="${sizes}"` : ''} alt="${m.alt || ''}" loading="lazy" decoding="async">`}
    ${m.type === 'video' ? html`<span class="play">${icon('play')}</span>` : ''}
    ${tileBadges(m)}
    <button type="button" class="tile-open" data-act="view" data-post="${post.id}" data-i="${i}" aria-label="${label}"></button>
    <div class="tile-tools">
      <button type="button" class="icon-btn glass-btn" data-act="dl" data-post="${post.id}" data-i="${i}" aria-label="Download ${label.toLowerCase()}" title="Download">${icon('download')}</button>
    </div>
  </div>`;
}

export function mediaGrid(post) {
  const list = post.media.slice(0, 4);
  if (!list.length) return '';
  const n = list.length;
  const hidden = post.sensitive && settings.get('sensitive') === 'blur';
  const style = n === 1 ? `--ar:${singleRatio(list[0])}` : '';
  return html`<div class="media n${n} ${hidden ? 'is-sensitive' : ''}" style="${style}" data-media-of="${post.id}">
    ${list.map((m, i) => tile(post, m, i, n))}
    ${hidden
      ? html`<div class="sensitive-cover"><p>The following media includes potentially sensitive content.</p><button type="button" class="btn" data-act="reveal">Show</button></div>`
      : ''}
  </div>`;
}

// ------------------------------------------------------------ embeds

function hostOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function cardView(card) {
  if (!card?.url) return '';
  const domain = card.domain || hostOf(card.url);
  if (card.kind === 'large' && card.image) {
    return html`<a class="card large" href="${card.url}" target="_blank" rel="noopener noreferrer nofollow">
      <div class="card-img"><img src="${card.image.url}" alt="" loading="lazy" decoding="async">
        ${card.label ? html`<span class="card-label ${card.label === 'LIVE' ? 'live' : ''}">${card.label}</span>` : ''}
        ${card.title ? html`<div class="card-overlay"><span>${card.title}</span></div>` : ''}</div>
    </a><div class="card-from">From ${domain}</div>`;
  }
  return html`<a class="card summary" href="${card.url}" target="_blank" rel="noopener noreferrer nofollow">
    ${card.image ? html`<div class="card-img"><img src="${card.image.url}" alt="" loading="lazy" decoding="async"></div>` : ''}
    <div class="card-copy">
      <span class="muted">${domain}</span>
      ${card.title ? html`<span class="card-title">${card.title}</span>` : ''}
      ${card.description ? html`<span class="card-desc">${card.description}</span>` : ''}
    </div>
  </a>`;
}

export function pollView(poll) {
  const total = poll.choices.reduce((s, c) => s + c.votes, 0);
  const top = Math.max(...poll.choices.map((c) => c.votes));
  const ends = poll.ends ? new Date(poll.ends) : null;
  const left = ends && ends > Date.now() ? relativeLeft(ends) : null;
  return html`<div class="poll">
    ${poll.choices.map((c) => {
      const pct = total ? Math.round((c.votes / total) * 1000) / 10 : 0;
      return html`<div class="poll-row ${c.votes === top && total ? 'top' : ''}">
        <i class="bar" style="width:${pct}%"></i><span>${c.label}</span><span>${pct}%</span>
      </div>`;
    })}
    <div class="poll-foot">${full(total)} ${total === 1 ? 'vote' : 'votes'} · ${poll.final || !left ? 'Final results' : left}</div>
  </div>`;
}

function relativeLeft(date) {
  const ms = date - Date.now();
  const h = Math.floor(ms / 3600000);
  if (h >= 24) return `${Math.floor(h / 24)} days left`;
  if (h >= 1) return `${h} hours left`;
  return `${Math.max(1, Math.floor(ms / 60000))} minutes left`;
}

export function noteView(note) {
  return html`<div class="note">
    <div class="note-head">${icon('notes')}<span>${note.title}</span></div>
    <div class="note-text rich">${note.text}</div>
    ${note.url ? html`<a class="note-foot" href="${note.url}" target="_blank" rel="noopener noreferrer">Context is written by people who use X, and appears when rated helpful by others.</a>` : ''}
  </div>`;
}

export function quoteView(q) {
  if (!q) return '';
  if (q.tombstone) return html`<div class="quote-tombstone">${q.message || 'This post is unavailable.'}</div>`;
  if (q.nested) {
    return html`<a class="quote-tombstone" href="/i/status/${q.id}">Quoted post · tap to open</a>`;
  }
  remember(q);
  const a = q.author;
  return html`<div class="quote" data-act="open" data-href="/${a.screenName}/status/${q.id}" data-post="${q.id}">
    <div class="quote-body">
      <div class="quote-head">
        ${avatar(a, 'xs', false)}
        ${nameBlock(a)}
        <span class="handle">@${a.screenName}</span>
        <span class="dot-sep muted"></span>
        <time class="muted" datetime="${q.createdAt}">${relative(q.createdAt)}</time>
      </div>
      ${q.text ? html`<div class="quote-text rich">${richText(q.text, q.entities)}</div>` : ''}
    </div>
    ${q.media.length ? mediaGrid(q) : ''}
  </div>`;
}

// ------------------------------------------------------------ actions

const bub = (content) => html`<span class="bub">${content}</span>`;
const num = (n) => (n ? html`<span class="num">${compact(n)}</span>` : html`<span class="num"></span>`);

// The bookmark slot doubles as the download button whenever there's media,
// including media that only lives in the quoted post.
function saveSlot(post, focal) {
  const owner = post.media.length ? post : post.quote?.media?.length ? post.quote : null;
  if (owner) {
    return html`<button type="button" class="act save" data-act="dl-post" data-post="${owner.id}" title="Download media" aria-label="Download media">${bub(icon('download', 'ic-19'))}</button>`;
  }
  if (focal) return '';
  return html`<span class="act save bookmarks" role="img" title="Bookmarks" aria-label="${full(post.stats.bookmarks)} bookmarks">${bub(icon('bookmark', 'ic-19'))}${num(post.stats.bookmarks)}</span>`;
}

function actions(post, { focal = false } = {}) {
  const s = post.stats;
  const intent = (path) => `https://x.com/intent/${path}`;
  const reposts = (s.reposts || 0) + (s.quotes || 0);
  return html`<div class="actions" role="group" aria-label="Post actions">
    <a class="act reply" href="${intent(`post?in_reply_to=${post.id}`)}" target="_blank" rel="noopener noreferrer" title="Reply on X" aria-label="${full(s.replies)} replies">${bub(icon('reply', 'ic-19'))}${num(s.replies)}</a>
    <a class="act repost" href="${intent(`retweet?tweet_id=${post.id}`)}" target="_blank" rel="noopener noreferrer" title="Repost on X" aria-label="${full(reposts)} reposts">${bub(icon('repost', 'ic-19'))}${num(reposts)}</a>
    <a class="act like" href="${intent(`like?tweet_id=${post.id}`)}" target="_blank" rel="noopener noreferrer" title="Like on X" aria-label="${full(s.likes)} likes">${bub(icon('like', 'ic-19'))}${num(s.likes)}</a>
    ${focal
      ? html`<span class="act views" role="img" title="Bookmarks" aria-label="${full(s.bookmarks)} bookmarks">${bub(icon('bookmark', 'ic-19'))}${num(s.bookmarks)}</span>`
      : html`<span class="act views" role="img" title="Views" aria-label="${full(s.views)} views">${bub(icon('views', 'ic-19'))}${num(s.views)}</span>`}
    <div class="act-pair">
      ${saveSlot(post, focal)}
      <button type="button" class="act share" data-act="share" data-post="${post.id}" title="Share" aria-label="Share">${bub(icon('share', 'ic-19'))}</button>
    </div>
  </div>`;
}

function replyingTo(post) {
  const names = post.replyTo?.mentions?.length ? post.replyTo.mentions : post.replyTo?.screenName ? [post.replyTo.screenName] : [];
  if (!names.length) return '';
  const shown = names.slice(0, 3);
  const rest = names.length - shown.length;
  return html`<div class="post-reply-to">Replying to ${shown.map((n, i) => html`${i ? ' ' : ''}<a href="/${n}">@${n}</a>`)}${rest > 0 ? ` and ${rest} other${rest > 1 ? 's' : ''}` : ''}</div>`;
}

function blocks(post) {
  return html`${post.media.length ? html`<div class="post-block">${mediaGrid(post)}</div>` : ''}${
    post.poll ? html`<div class="post-block">${pollView(post.poll)}</div>` : ''
  }${!post.media.length && post.card ? html`<div class="post-block">${cardView(post.card)}</div>` : ''}${
    post.quote ? html`<div class="post-block">${quoteView(post.quote)}</div>` : ''
  }${post.note ? html`<div class="post-block">${noteView(post.note)}</div>` : ''}`;
}

// ------------------------------------------------------------ timeline row

export function postView(post, { joinedAbove = false, joinedBelow = false, inThread = false, pinned = false } = {}) {
  if (!post) return '';
  if (post.tombstone) return html`<div class="tombstone">${post.message}</div>`;
  remember(post);
  const a = post.author;
  const href = `/${a.screenName}/status/${post.id}`;
  const long = post.long || post.text.length > 600;
  return html`<article class="post ${joinedAbove ? 'joined-above' : ''} ${joinedBelow ? 'joined-below' : ''}" data-act="open" data-href="${href}" data-post="${post.id}">
    ${post.repostedBy
      ? html`<div class="post-social">${icon('repost')}<span><a href="/${post.repostedBy.screenName}">${post.repostedBy.name}</a> reposted</span></div>`
      : pinned
        ? html`<div class="post-social">${icon('pin')}<span>Pinned</span></div>`
        : ''}
    <div class="post-gutter">${avatar(a)}</div>
    <div class="post-main">
      <div class="post-head">
        <a href="/${a.screenName}" class="name-link">${nameBlock(a)}</a>
        <a href="/${a.screenName}" class="handle" tabindex="-1">@${a.screenName}</a>
        <span class="dot-sep" aria-hidden="true"></span>
        <a class="when" href="${href}" title="${fullStamp(post.createdAt)}"><time datetime="${post.createdAt}">${relative(post.createdAt)}</time></a>
        <button type="button" class="icon-btn sm post-more" data-act="post-menu" data-post="${post.id}" aria-label="More">${icon('more', 'ic-18')}</button>
      </div>
      ${post.replyTo && !inThread ? replyingTo(post) : ''}
      ${post.text ? html`<div class="post-text rich ${long ? 'clamped' : ''}">${richText(post.text, post.entities)}</div>` : ''}
      ${long ? html`<a class="show-more" href="${href}">Show more</a>` : ''}
      ${blocks(post)}
      ${actions(post)}
    </div>
  </article>`;
}

// ------------------------------------------------------------ focal post

export function focalView(post, { joinedAbove = false } = {}) {
  remember(post);
  const a = post.author;
  const s = post.stats;
  const owner = post.media.length ? post : post.quote?.media?.length ? post.quote : null;
  const count = owner?.media.length || 0;
  return html`<article class="focal ${joinedAbove ? 'joined-above' : ''}" data-post="${post.id}">
    <div class="focal-head">
      ${avatar(a)}
      <div class="focal-who">
        <a href="/${a.screenName}">${nameBlock(a)}</a>
        <a href="/${a.screenName}" class="handle">@${a.screenName}</a>
      </div>
      ${count
        ? html`<button type="button" class="btn btn-primary" data-act="dl-post" data-post="${owner.id}">${icon('download')}<span>${count > 1 ? `Save all ${count}` : 'Save'}</span></button>`
        : ''}
      <button type="button" class="icon-btn sm post-more" data-act="post-menu" data-post="${post.id}" aria-label="More">${icon('more', 'ic-18')}</button>
    </div>
    ${post.replyTo ? replyingTo(post) : ''}
    ${post.text ? html`<div class="focal-text rich">${richText(post.text, post.entities)}</div>` : ''}
    ${blocks(post)}
    ${post.edited ? html`<div class="edited">Last edited ${clock(post.createdAt)} · ${longDate(post.createdAt)}</div>` : ''}
    <div class="focal-meta">
      <a href="${post.url}" target="_blank" rel="noopener noreferrer" title="${fullStamp(post.createdAt)}">${clock(post.createdAt)} · ${longDate(post.createdAt)}</a>
      ${s.views ? html`<span class="dot-sep" aria-hidden="true"></span><span><b>${compact(s.views)}</b> ${s.views === 1 ? 'View' : 'Views'}</span>` : ''}
    </div>
    ${actions(post, { focal: true })}
  </article>`;
}

// ------------------------------------------------------------ skeleton

export function postSkeleton(n = 3) {
  return html`${Array.from({ length: n }, () => html`<div class="post" aria-hidden="true" style="cursor:default">
    <div class="post-gutter"><div class="avatar skel"></div></div>
    <div class="post-main">
      <div class="skel" style="height:14px;width:46%;margin-top:3px"></div>
      <div class="skel" style="height:14px;width:92%;margin-top:10px"></div>
      <div class="skel" style="height:14px;width:70%;margin-top:8px"></div>
      <div class="skel" style="height:180px;margin-top:12px;border-radius:16px"></div>
      <div style="height:44px"></div>
    </div>
  </div>`)}`;
}
