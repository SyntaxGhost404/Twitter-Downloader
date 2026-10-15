import { html, render, icon, on } from '../lib/dom.js';
import { relative, compact } from '../lib/format.js';
import { history } from '../lib/store.js';
import { api } from '../api.js';
import { avatar, nameBlock } from '../components/post.js';
import { navigate } from '../router.js';
import { toastError } from '../components/toast.js';
import { confirmDialog } from '../components/sheet.js';
import { brandMark } from './shared.js';

const STATUS = /(?:^|\/)status(?:es)?\/(\d{5,25})/;
const PROFILE = /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})(?:\/(media|with_replies|highlights|likes))?\/?(?:[?#].*)?$/i;

// Quick local read of the input for the hint line; the server has the final say.
function sniff(text) {
  const t = text.trim();
  if (!t) return null;
  const links = t.match(/https?:\/\/\S+/g) || [];
  const posts = new Set();
  for (const l of links) {
    const m = STATUS.exec(l);
    if (m) posts.add(m[1]);
  }
  if (posts.size > 1) return { kind: 'batch', ids: [...posts] };
  const status = STATUS.exec(t);
  if (status) {
    const who = /(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})\/status/i.exec(t);
    return { kind: 'post', id: status[1], who: who && who[1] !== 'i' ? who[1] : null };
  }
  const profile = PROFILE.exec(t);
  if (profile) return { kind: 'user', who: profile[1] };
  if (/^@?[A-Za-z0-9_]{1,15}$/.test(t)) return { kind: 'user', who: t.replace('@', '') };
  if (/^\d{5,25}$/.test(t)) return { kind: 'post', id: t };
  if (/t\.co\/|pic\.(x|twitter)\.com/i.test(t)) return { kind: 'short' };
  return { kind: 'unknown' };
}

function hintFor(s) {
  if (!s) return '';
  switch (s.kind) {
    case 'post':
      return html`${icon('photos')}<span>${s.who ? `Post by @${s.who}` : 'Post'} · photos, videos and GIFs</span>`;
    case 'user':
      return html`${icon('person')}<span>Profile · @${s.who}</span>`;
    case 'batch':
      return html`${icon('collection')}<span>${s.ids.length} posts · open them together</span>`;
    case 'short':
      return html`${icon('link')}<span>Short link · we’ll follow it</span>`;
    default:
      return html`${icon('info')}<span>Paste an x.com link, a @username or a post ID</span>`;
  }
}

// Every row leads with the same two lines: the name (with room to itself, next
// to the remove button) and a muted meta line that truncates the handle before
// it ever squeezes the date. Posts then add their text and first thumbnail.
function historyRow(item) {
  const head = html`<div class="recent-head">${nameBlock(item)}<button type="button" class="icon-btn sm recent-forget" data-forget="${item.key}" aria-label="Remove from recent">${icon('close', 'ic-18')}</button></div>`;
  if (item.kind === 'post') {
    const thumb = item.thumbs?.[0];
    return html`<div class="recent" role="link" tabindex="0" data-go="/${item.screenName}/status/${item.id}">
      ${avatar(item, '', false)}
      <div class="recent-main">
        ${head}
        <div class="recent-meta"><span class="handle">@${item.screenName}</span><span class="dot-sep" aria-hidden="true"></span><time datetime="${item.createdAt}">${relative(item.createdAt)}</time></div>
        <div class="recent-body">
          ${item.text ? html`<p class="recent-text">${item.text}</p>` : html`<p class="recent-text muted">${item.count} ${item.count === 1 ? 'item' : 'items'}</p>`}
          ${thumb
            ? html`<span class="recent-thumb"><img src="${thumb}" alt="" loading="lazy" decoding="async">${item.count > 1 ? html`<span class="cell-multi">${icon('collection')}</span>` : ''}</span>`
            : ''}
        </div>
      </div>
    </div>`;
  }
  return html`<div class="recent" role="link" tabindex="0" data-go="/${item.screenName}">
    ${avatar(item, '', false)}
    <div class="recent-main">
      ${head}
      <div class="recent-meta"><span class="handle">@${item.screenName}</span>${item.mediaCount ? html`<span class="dot-sep" aria-hidden="true"></span><span>${compact(item.mediaCount)} media</span>` : ''}</div>
    </div>
  </div>`;
}

function recentSection() {
  const items = history.all();
  if (!items.length) {
    return html`<ul class="tips">
      <li>${icon('photos')}<div><b>Posts</b><span>Every photo in original resolution, videos in each quality X offers, GIFs as MP4 or real GIF.</span></div></li>
      <li>${icon('grid')}<div><b>Profiles</b><span>Banner and avatar at full size, plus the whole media grid. Select a bunch and save them as one ZIP.</span></div></li>
      <li>${icon('share')}<div><b>Share straight from X</b><span>Install Snag from your browser menu, then pick it in X’s share sheet.</span></div></li>
      <li>${icon('link')}<div><b>Swap the domain</b><span>Any x.com link works here: keep the path, change the host to ${location.host}.</span></div></li>
    </ul>`;
  }
  return html`<div class="list-head"><h2>Recent</h2><button type="button" class="btn btn-ghost" data-clear>Clear all</button></div>
    ${items.map(historyRow)}`;
}

export async function mount(root) {
  render(root, html`
    <header class="topbar">
      <a class="avatar sm" href="/settings/session" data-me aria-label="Your X session"></a>
      <div class="topbar-center">${brandMark()}</div>
    </header>
    <section class="composer">
      <div data-me-big></div>
      <form class="composer-field" novalidate>
        <label class="visually-hidden" for="snag-input">Post or profile link</label>
        <textarea id="snag-input" data-primary-input rows="1" placeholder="Paste a post or profile link" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="go"></textarea>
        <div class="composer-hint" hidden></div>
        <div class="composer-bar">
          <button type="button" class="icon-btn" data-paste title="Paste from clipboard" aria-label="Paste from clipboard">${icon('link')}</button>
          <button type="button" class="icon-btn" data-clear-input title="Clear" aria-label="Clear" hidden>${icon('close')}</button>
          <span class="grow"></span>
          <button type="submit" class="btn btn-accent" data-go disabled>Snag</button>
        </div>
      </form>
    </section>
    <div data-guest></div>
    <section data-recent>${recentSection()}</section>
  `);

  const input = root.querySelector('textarea');
  const hint = root.querySelector('.composer-hint');
  const go = root.querySelector('[data-go]');
  const clearBtn = root.querySelector('[data-clear-input]');
  const form = root.querySelector('form');
  let busy = false;

  const autosize = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(168, input.scrollHeight)}px`;
  };
  const update = () => {
    const s = sniff(input.value);
    hint.hidden = !s;
    hint.classList.toggle('warn', s?.kind === 'unknown');
    if (s) render(hint, hintFor(s));
    go.disabled = busy || !s || s.kind === 'unknown';
    clearBtn.hidden = !input.value;
    autosize();
    return s;
  };

  async function submit() {
    const s = update();
    if (!s || s.kind === 'unknown' || busy) return;
    if (s.kind === 'batch') {
      navigate(`/batch?ids=${s.ids.join(',')}`);
      return;
    }
    busy = true;
    go.disabled = true;
    go.textContent = 'Snagging…';
    try {
      const r = await api.resolve(input.value.trim());
      if (r.type === 'post') {
        navigate(`/${r.screenName || 'i'}/status/${r.id}${r.mediaIndex ? `/photo/${r.mediaIndex}` : ''}`);
      } else if (r.type === 'user' && r.screenName) {
        navigate(`/${r.screenName}${r.tab ? `/${r.tab === 'replies' ? 'with_replies' : r.tab}` : ''}`);
      } else {
        toastError('That link doesn’t point to a post or profile on X.');
      }
    } catch (err) {
      toastError(err.message);
    } finally {
      busy = false;
      go.textContent = 'Snag';
      update();
    }
  }

  input.addEventListener('input', update);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submit();
    }
  });
  input.addEventListener('paste', () => {
    // a single clean link: go straight there
    setTimeout(() => {
      const s = update();
      if (s && (s.kind === 'post' || s.kind === 'user') && !/\s/.test(input.value.trim())) submit();
    }, 0);
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    submit();
  });
  clearBtn.addEventListener('click', () => {
    input.value = '';
    update();
    input.focus();
  });
  root.querySelector('[data-paste]').addEventListener('click', async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text) return toastError('Your clipboard is empty.');
      input.value = text.trim();
      const s = update();
      if (s && s.kind !== 'unknown') submit();
    } catch {
      input.focus();
      toastError('Clipboard access was blocked. Paste with a long-press or Ctrl+V instead.');
    }
  });

  const recent = root.querySelector('[data-recent]');
  on(recent, 'click', '[data-go]', (e, row) => {
    if (e.target.closest('[data-forget], a')) return;
    navigate(row.dataset.go);
  });
  on(recent, 'keydown', '[data-go]', (e, row) => {
    if (e.key === 'Enter') navigate(row.dataset.go);
  });
  on(recent, 'click', '[data-forget]', (e, btn) => {
    e.stopPropagation();
    history.remove(btn.dataset.forget);
  });
  on(recent, 'click', '[data-clear]', async () => {
    if (await confirmDialog({ title: 'Clear recent?', body: 'This only clears the list on this device.', confirm: 'Clear', danger: true })) history.clear();
  });
  const unsub = history.subscribe(() => render(recent, recentSection()));

  // who's signed in (avatar in the corner and next to the composer)
  api.status().then((s) => {
    const me = s.session?.viewer;
    const small = root.querySelector('[data-me]');
    const big = root.querySelector('[data-me-big]');
    if (me) {
      small.href = `/${me.screenName}`;
      small.classList.toggle('square', me.avatarShape === 'square');
      small.setAttribute('aria-label', `Your profile, @${me.screenName}`);
      render(small, html`<img src="${me.avatar}" alt="">`);
      render(big, avatar(me));
    } else {
      render(small, html`<img src="/img/avatar-default.svg" alt="">`);
      render(big, html`<span class="avatar"><img src="/img/avatar-default.svg" alt=""></span>`);
      render(root.querySelector('[data-guest]'), html`<div class="guest-banner">${icon('info')}<div>
        <b>Guest mode</b>
        <p>Single posts and profile headers work without an account. Add an X session to load media grids, replies and search.</p>
        <a class="btn btn-primary" href="/settings/session">Add X session</a>
      </div></div>`);
    }
  }).catch(() => {});

  if (matchMedia('(hover: hover)').matches) setTimeout(() => input.focus({ preventScroll: true }), 50);

  return {
    destroy: unsub,
    resume() {
      render(recent, recentSection());
    },
  };
}
