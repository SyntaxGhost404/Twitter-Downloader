import { html, render, icon, on, revealImages, spinner } from '../lib/dom.js';
import { bytes, duration, resolution, plural } from '../lib/format.js';
import { rememberPost } from '../lib/store.js';
import { api } from '../api.js';
import { postView, focalView, postSkeleton, sized } from '../components/post.js';
import { wirePosts, setFeatures } from '../components/menus.js';
import { watchGifs } from '../components/player.js';
import { downloadMedia, downloadGif, copyImage, copyText, sizeOf } from '../lib/download.js';
import { goBack, rewrite } from '../router.js';
import { topbar, errorBlock } from './shared.js';

let gifSupported = false;

function panel(post) {
  const counts = { photo: 0, video: 0, gif: 0 };
  post.media.forEach((m) => counts[m.type]++);
  const summary = Object.entries(counts)
    .filter(([, n]) => n)
    .map(([t, n]) => `${n} ${plural(n, t === 'gif' ? 'GIF' : t)}`)
    .join(' · ');

  return html`<section class="dl-panel" aria-label="Media in this post">
    <div class="dl-panel-head">
      <div><h2>Media</h2><p>${summary}</p></div>
      ${post.media.length > 1 ? html`<button type="button" class="btn btn-outline" data-act="dl-post" data-post="${post.id}">${icon('download')}<span>All as ZIP</span></button>` : ''}
    </div>
    <ul class="dl-list">
      ${post.media.map((m, i) => {
        const title = `${m.type === 'gif' ? 'GIF' : m.type === 'video' ? 'Video' : 'Photo'}${post.media.length > 1 ? ` ${i + 1}` : ''}`;
        const facts = m.type === 'photo'
          ? [m.width && `${m.width} × ${m.height}`, m.ext?.toUpperCase()]
          : [m.duration && duration(m.duration), m.width && `${m.width} × ${m.height}`];
        return html`<li class="dl-row" data-row="${i}">
          <button type="button" class="dl-thumb" data-act="view" data-post="${post.id}" data-i="${i}" aria-label="View ${title}">
            <img src="${sized(m.thumb, 'small')}" alt="" loading="lazy">
            ${m.type !== 'photo' ? html`<span class="tile-badge">${m.type === 'gif' ? 'GIF' : duration(m.duration)}</span>` : ''}
          </button>
          <div class="dl-info">
            <div class="dl-title">${title}</div>
            <div class="dl-sub">${facts.filter(Boolean).join(' · ')}${m.type === 'photo' ? html` · <span data-size="${m.url}">…</span>` : ''}</div>
          </div>
          <div class="dl-actions">
            <button type="button" class="icon-btn" data-panel="copy" data-i="${i}" aria-label="${m.type === 'photo' ? 'Copy image' : 'Copy link'}" title="${m.type === 'photo' ? 'Copy image' : 'Copy link'}">${icon('copy')}</button>
            <button type="button" class="icon-btn primary" data-panel="dl" data-i="${i}" aria-label="Download ${title}" title="Download">${icon('download')}</button>
          </div>
          ${m.type === 'video' && m.variants?.length
            ? html`<div class="dl-variants" role="radiogroup" aria-label="Quality">
                ${m.variants.map((v, k) => html`<button type="button" class="chip" role="radio" aria-checked="${String(k === 0)}" data-variant="${k}">${resolution(v) || 'Video'} <span class="muted" data-size="${v.url}"></span></button>`)}
              </div>`
            : ''}
          ${m.type === 'gif' && m.variants?.length
            ? html`<div class="dl-variants" role="radiogroup" aria-label="Format">
                <button type="button" class="chip" role="radio" aria-checked="true" data-format="mp4">MP4 <span class="muted" data-size="${m.variants[0].url}"></span></button>
                ${gifSupported ? html`<button type="button" class="chip" role="radio" aria-checked="false" data-format="gif">GIF <span class="muted">converted</span></button>` : ''}
              </div>`
            : ''}
        </li>`;
      })}
    </ul>
  </section>`;
}

function fillSizes(root) {
  for (const node of root.querySelectorAll('[data-size]')) {
    sizeOf(node.dataset.size).then((b) => {
      node.textContent = b ? (node.closest('.chip') ? `· ${bytes(b)}` : bytes(b)) : node.closest('.chip') ? '' : 'size unknown';
    });
  }
}

function threadRows(threads) {
  return threads.map((posts) =>
    posts.map((p, i) => postView(p, { joinedAbove: i > 0, joinedBelow: i < posts.length - 1, inThread: i > 0 })),
  );
}

export async function mount(root, params) {
  const id = params.id;
  render(root, html`${topbar({ title: 'Post' })}<div data-body>${postSkeleton(1)}</div>`);
  root.querySelector('[data-back]').addEventListener('click', () => goBack());
  const body = root.querySelector('[data-body]');
  const unwire = wirePosts(root);
  let data = null;
  let cursor = null;
  let loadingMore = false;
  let viewerOpened = false;

  api.status().then((s) => {
    gifSupported = Boolean(s.features?.gif);
    setFeatures(s.features || {});
  }).catch(() => {});

  async function load() {
    render(body, postSkeleton(1));
    try {
      [data] = await Promise.all([api.post(id), api.status().then((s) => (gifSupported = Boolean(s.features?.gif))).catch(() => {})]);
    } catch (err) {
      render(body, errorBlock(err));
      body.querySelector('[data-retry]')?.addEventListener('click', load);
      return;
    }
    const post = data.post;
    rememberPost(post);
    cursor = data.cursor;
    const snippet = post.text ? `: “${post.text.slice(0, 60)}${post.text.length > 60 ? '…' : ''}”` : '';
    document.title = `${post.author.name} on X${snippet} · Snag`;

    const canonical = `/${post.author.screenName}/status/${post.id}`;
    if (location.pathname !== canonical) rewrite(canonical);

    render(body, html`
      ${data.ancestors.map((p, i) => postView(p, { joinedAbove: i > 0, joinedBelow: true }))}
      ${focalView(post, { joinedAbove: data.ancestors.length > 0 })}
      ${post.media.length ? panel(post) : ''}
      ${post.quote?.media?.length && !post.media.length ? panel(post.quote) : ''}
      <section data-replies>
        ${data.partial
          ? html`<div class="replies-head">Replies need an X session. <a class="link" href="/settings/session">Add one in Settings</a>.</div>`
          : data.replies.length
            ? threadRows(data.replies)
            : cursor
              ? spinner()
              : noReplies()}
      </section>
      <div data-more></div>
    `);
    revealImages(body);
    watchGifs(body);
    fillSizes(body);
    if (!data.partial && !data.replies.length && cursor) findReplies();
    else renderMore();
    if (data.ancestors.length) {
      // keep the focal post in view, like the app does
      body.querySelector('.focal')?.scrollIntoView({ block: 'start' });
      window.scrollBy(0, -60);
    }

    if (params.kind && params.n && !viewerOpened && post.media.length) {
      viewerOpened = true;
      const index = Math.min(post.media.length, Math.max(1, Number(params.n))) - 1;
      import('../components/viewer.js').then(({ openViewer }) => openViewer(post, index));
    }
  }

  function renderMore() {
    const slot = body.querySelector('[data-more]');
    if (!slot) return;
    render(slot, cursor ? html`<button type="button" class="more-row" data-load-more>Show more replies</button>` : '');
  }

  const noReplies = () => html`<div class="end-row">${data.post.stats?.replies ? 'No replies to show.' : 'No replies yet.'}</div>`;

  async function loadMore() {
    const page = await api.replies(id, cursor);
    cursor = page.cursor;
    if (!page.replies.length) return;
    const list = body.querySelector('[data-replies]');
    list.querySelector('.end-row, .spinner')?.remove();
    list.insertAdjacentHTML('beforeend', html`${threadRows(page.replies)}`.toString());
    revealImages(list);
    watchGifs(list);
  }

  // X sometimes answers with no reply threads at all and only a cursor (it
  // parks replies it ranks low behind "Show more replies"), so follow it a few
  // pages before saying there is nothing here.
  async function findReplies() {
    const list = body.querySelector('[data-replies]');
    loadingMore = true;
    try {
      for (let page = 0; page < 3 && cursor && !list.querySelector('.post'); page++) await loadMore();
    } catch {
      // the "Show more replies" button below lets the person try again
    }
    loadingMore = false;
    list.querySelector('.spinner')?.remove();
    if (!list.querySelector('.post') && !cursor) render(list, noReplies());
    renderMore();
  }

  on(body, 'click', '[data-load-more]', async (e, btn) => {
    if (loadingMore || !cursor) return;
    loadingMore = true;
    btn.textContent = 'Loading…';
    try {
      await loadMore();
    } catch (err) {
      btn.textContent = err.message || 'Couldn’t load more replies';
      loadingMore = false;
      return;
    }
    loadingMore = false;
    const list = body.querySelector('[data-replies]');
    if (!list.querySelector('.post, .end-row') && !cursor) render(list, noReplies());
    renderMore();
  });

  // download panel: quality chips and buttons
  on(body, 'click', '.dl-variants .chip', (e, chip) => {
    for (const c of chip.parentElement.children) {
      c.setAttribute('aria-checked', String(c === chip));
    }
  });
  on(body, 'click', '[data-panel]', (e, btn) => {
    const row = btn.closest('.dl-row');
    const owner = btn.closest('.dl-panel').querySelector('[data-post]')?.dataset.post;
    const post = owner === data.post.id ? data.post : data.post.quote;
    const i = Number(btn.dataset.i);
    const m = post.media[i];
    const chosen = row.querySelector('.chip[aria-checked="true"]');
    if (btn.dataset.panel === 'copy') {
      if (m.type === 'photo') copyImage(m.url);
      else copyText(m.variants?.[Number(chosen?.dataset.variant) || 0]?.url || m.url, 'Video link copied');
      return;
    }
    if (m.type === 'gif' && chosen?.dataset.format === 'gif') return downloadGif(post, i);
    const variant = m.variants?.[Number(chosen?.dataset.variant) || 0];
    downloadMedia(post, i, { variant });
  });

  load();
  return { destroy: unwire };
}
