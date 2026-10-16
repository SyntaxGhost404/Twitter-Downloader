import { html, render, icon, on, revealImages, spinner } from '../lib/dom.js';
import { compact, full, joined, born, duration } from '../lib/format.js';
import { bioText } from '../lib/text.js';
import { settings, rememberUser } from '../lib/store.js';
import { api, errorCopy, ApiError } from '../api.js';
import { postView, badges, sized, registry, remember } from '../components/post.js';
import { wirePosts, mediaMenu } from '../components/menus.js';
import { watchGifs } from '../components/player.js';
import { openSheet } from '../components/sheet.js';
import { toast, toastError } from '../components/toast.js';
import { downloadZip, downloadMedia, copyText, shareLink } from '../lib/download.js';
import { goBack, rewrite, navigate } from '../router.js';
import { errorBlock, missingProfile } from './shared.js';

const TAB_FROM_PATH = { with_replies: 'replies', replies: 'replies', media: 'media', photos: 'media', videos: 'media', highlights: 'highlights', likes: 'likes', reposts: 'reposts', posts: 'posts' };
const PATH_FOR_TAB = { posts: 'posts', replies: 'with_replies', reposts: 'reposts', media: 'media', highlights: 'highlights', likes: 'likes' };
const MEDIA_FILTERS = [
  ['media', 'All'],
  ['photos', 'Photos'],
  ['videos', 'Videos'],
];

const EMPTY = {
  posts: (u) => [`@${u} hasn’t posted`, 'When they do, their posts will show up here.'],
  replies: (u) => [`@${u} hasn’t replied`, 'When they do, their replies will show up here.'],
  reposts: (u) => [`@${u} hasn’t reposted`, 'When they do, their reposts will show up here.'],
  media: (u) => [`@${u} hasn’t posted media`, 'Once they do, those posts will show up here.'],
  photos: (u) => [`No photos from @${u}`, 'Photos they post will show up here.'],
  videos: (u) => [`No videos from @${u}`, 'Videos and GIFs they post will show up here.'],
  highlights: (u) => [`@${u} hasn’t highlighted posts`, 'Highlighted posts will show up here.'],
  likes: () => ['You don’t have any likes yet', 'Tap the heart on any post to show it some love. When you do, it’ll show up here.'],
};

function pseudoPost(user, kind) {
  const isAvatar = kind === 'avatar';
  const url = isAvatar ? user.avatarOriginal : user.banner;
  const ext = (/\.(png|jpe?g|webp|gif)(?:$|\?)/i.exec(url)?.[1] || 'jpg').toLowerCase().replace('jpeg', 'jpg');
  return {
    id: `${kind}-${user.id}`,
    author: user,
    text: isAvatar ? `${user.name}’s profile photo` : `${user.name}’s header photo`,
    entities: [],
    createdAt: null,
    stats: {},
    media: [{ key: kind, type: 'photo', url, thumb: isAvatar ? user.avatar : url, preview: url, ext, filename: `${user.screenName}_${kind}.${ext}` }],
  };
}

function header(user, me) {
  const square = user.avatarShape === 'square';
  return html`
    <a class="banner ${user.banner ? 'has-img' : ''}" ${user.banner ? html`data-pa="banner" href="${user.banner}" aria-label="Header photo"` : ''}>
      ${user.banner ? html`<img src="${user.banner}" alt="" decoding="async">` : ''}
    </a>
    <div class="profile-head">
      <div class="profile-row">
        <a class="profile-avatar ${square ? 'square' : ''}" data-pa="avatar" href="${user.avatarOriginal}" aria-label="Profile photo">
          <img src="${user.avatar}" alt="" decoding="async">
        </a>
        <div class="profile-actions">
          <button type="button" class="icon-btn" data-pa="more" aria-label="More">${icon('more')}</button>
          <button type="button" class="icon-btn" data-pa="images" aria-label="Save profile photos" title="Save profile photos">${icon('photos')}</button>
          <button type="button" class="btn btn-primary" data-pa="save">${icon('download')}<span>Save media</span></button>
        </div>
      </div>
      <div class="profile-names">
        <h1><span>${user.name}</span>${badges(user)}</h1>
        <div class="handle">@${user.screenName}${user.followsYou ? html`<span class="follows-you">Follows you</span>` : ''}</div>
        ${user.parody ? html`<span class="parody">${user.parody === 'Parody' ? 'Parody account' : `${user.parody} account`}</span>` : ''}
      </div>
      ${user.bio ? html`<div class="profile-bio rich">${bioText(user.bio, user.bioEntities)}</div>` : ''}
      <div class="profile-meta">
        ${user.category ? html`<span>${icon('article')}${user.category}</span>` : ''}
        ${user.affiliation ? html`<span>${user.affiliation.badge ? html`<img class="affiliate" src="${user.affiliation.badge}" alt="">` : icon('people')}${user.affiliation.name}</span>` : ''}
        ${user.location ? html`<span>${icon('location')}${user.location}</span>` : ''}
        ${user.website ? html`<a href="${user.website.url}" target="_blank" rel="noopener noreferrer nofollow">${icon('link')}${user.website.display}</a>` : ''}
        ${user.birthdate ? html`<span>${icon('balloon')}${born(user.birthdate)}</span>` : ''}
        ${user.createdAt ? html`<span>${icon('calendar')}${joined(user.createdAt)}</span>` : ''}
      </div>
      <div class="profile-counts">
        <a href="https://x.com/${user.screenName}/following" target="_blank" rel="noopener noreferrer"><b>${compact(user.following)}</b> Following</a>
        <a href="https://x.com/${user.screenName}/verified_followers" target="_blank" rel="noopener noreferrer"><b>${compact(user.followers)}</b> Followers</a>
        ${user.mediaCount ? html`<span><b>${compact(user.mediaCount)}</b> Media</span>` : ''}
      </div>
      ${!me ? html`<p class="profile-note">Header photos work in guest mode. <a class="link" href="/settings/session">Add an X session</a> to browse @${user.screenName}’s posts and media.</p>` : ''}
    </div>`;
}

function tabs(user, active, me) {
  const list = [
    ['posts', 'Posts'],
    ['replies', 'Replies'],
    ['reposts', 'Reposts'],
    ['media', 'Media'],
  ];
  if (user.highlights) list.push(['highlights', 'Highlights']);
  if (me && me.id === user.id) list.push(['likes', 'Likes']);
  return html`<nav class="tabs" role="tablist" aria-label="Profile timelines">
    ${list.map(([k, label]) => html`<a class="tab" role="tab" href="/${user.screenName}/${PATH_FOR_TAB[k]}" data-tab="${k}" aria-selected="${String(k === active)}"><span>${label}</span></a>`)}
  </nav>`;
}

function cell(post, selected) {
  const m = post.media[0];
  const more = post.media.length > 1;
  return html`<div class="cell ${selected ? 'selected' : ''}" data-cell="${post.id}" role="button" tabindex="0" aria-label="${m.type === 'photo' ? 'Photo' : m.type === 'gif' ? 'GIF' : 'Video'}${more ? `, ${post.media.length} items` : ''}">
    <img class="loading" src="${sized(m.thumb, 'small')}" alt="${m.alt || ''}" loading="lazy" decoding="async">
    ${more ? html`<span class="cell-multi">${icon('collection')}</span>` : ''}
    ${m.type !== 'photo' ? html`<div class="tile-badges"><span class="tile-badge">${m.type === 'gif' ? 'GIF' : duration(m.duration)}</span></div>` : ''}
    <span class="cell-check">${icon('check')}</span>
  </div>`;
}

export async function mount(root, params) {
  let user = null;
  let me = null;
  let active = TAB_FROM_PATH[params.tab] || null;
  let mediaFilter = params.tab === 'photos' || params.tab === 'videos' ? params.tab : 'media';
  const state = {}; // per tab: { posts: [], entries: [], cursor, done, loading, error }
  let selecting = false;
  const selected = new Set();
  let observer = null;

  render(root, html`<div class="profile">
    <div class="profile-bar">
      <button type="button" class="icon-btn glass-btn" data-back aria-label="Back">${icon('back')}</button>
      <div class="bar-title"><h1></h1><p></p></div>
    </div>
    <div data-head>
      <div class="banner"></div>
      <div class="profile-head"><div class="profile-row"><div class="profile-avatar skel"></div></div>
        <div class="skel" style="height:22px;width:45%;margin-top:12px"></div>
        <div class="skel" style="height:14px;width:30%;margin-top:8px"></div>
        <div class="skel" style="height:14px;width:85%;margin-top:18px"></div>
      </div>
    </div>
    <div data-tabs></div>
    <div data-body></div>
    <div class="selection-bar glass" data-selection>
      <button type="button" class="icon-btn" data-sel="cancel" aria-label="Cancel selection">${icon('close')}</button>
      <span class="count"><b>Tap to select</b><small></small></span>
      <button type="button" class="btn btn-outline" data-sel="all">Select all</button>
      <button type="button" class="btn btn-accent" data-sel="download" aria-label="Download" disabled>${icon('download')}<span>Download</span></button>
    </div>
  </div>`);

  const bar = root.querySelector('.profile-bar');
  const head = root.querySelector('[data-head]');
  const tabsEl = root.querySelector('[data-tabs]');
  const body = root.querySelector('[data-body]');
  const selBar = root.querySelector('[data-selection]');
  root.querySelector('[data-back]').addEventListener('click', () => goBack());

  const unwire = wirePosts(root, {
    gridItems: () => flatItems(),
  });

  // ---------------------------------------------------------- header bar

  const onScroll = () => {
    const banner = head.querySelector('.banner');
    const limit = banner ? banner.offsetHeight - bar.offsetHeight + 40 : 80;
    bar.classList.toggle('solid', window.scrollY > limit);
  };

  // ---------------------------------------------------------- data

  async function loadUser() {
    try {
      const status = await api.status().catch(() => null);
      me = status?.session?.viewer || null;
      if (params.userId) {
        const r = await api.resolve(`https://x.com/i/user/${params.userId}`);
        if (!r.screenName) throw Object.assign(new Error('That account could not be found.'), { code: 'not_found' });
        params.user = r.screenName;
      }
      const r = await api.user(params.user);
      user = r.user;
    } catch (err) {
      if (['not_found', 'suspended', 'unavailable'].includes(err.code) && params.user) {
        render(head, missingProfile(params.user, err));
        document.title = `@${params.user} · Snag`;
        return;
      }
      bar.classList.add('solid');
      render(head, html`<div style="height:var(--topbar-h)"></div>${errorBlock(err)}`);
      head.querySelector('[data-retry]')?.addEventListener('click', loadUser);
      return;
    }
    rememberUser(user);
    document.title = `${user.name} (@${user.screenName}) · Snag`;
    if (!active) active = settings.get('defaultTab') || 'media';
    if (active === 'likes' && me?.id !== user.id) active = 'media';
    syncUrl();

    render(bar.querySelector('h1'), html`<span style="overflow:hidden;text-overflow:ellipsis">${user.name}</span>${badges(user)}`);
    bar.querySelector('p').textContent = `${full(user.posts)} posts`;
    render(head, header(user, me));
    render(tabsEl, tabs(user, active, me));
    onScroll();
    showTab();
  }

  function syncUrl() {
    const sub = active === 'media' && mediaFilter !== 'media' ? mediaFilter : PATH_FOR_TAB[active];
    const def = settings.get('defaultTab') || 'media';
    const path = active === def && mediaFilter === 'media' ? `/${user.screenName}` : `/${user.screenName}/${sub}`;
    if (location.pathname !== path) rewrite(path);
  }

  const tabKey = () => (active === 'media' ? mediaFilter : active);

  async function loadMore() {
    const key = tabKey();
    const s = (state[key] ??= { entries: [], posts: [], cursor: null, done: false, loading: false, error: null, pinned: null });
    if (s.loading || s.done) return;
    if (!me) {
      s.error = new ApiError(401, { code: 'auth_required', message: 'Profile timelines need an X session. Add your cookies in Settings.' });
      s.done = true;
      renderTabBody();
      return;
    }
    s.loading = true;
    s.error = null;
    renderStatus();
    try {
      const page = await api.timeline(user.id, key, s.cursor);
      if (key !== tabKey()) {
        s.loading = false;
        return;
      }
      if (page.pinned && !s.pinned) s.pinned = page.pinned;
      const seen = new Set(s.posts.map((p) => p.id));
      const fresh = page.entries.filter((e) => e.kind !== 'post' || !seen.has(e.post.id));
      s.entries.push(...fresh);
      for (const e of fresh) {
        if (e.kind === 'post') {
          s.posts.push(e.post);
          remember(e.post);
        } else e.posts.forEach(remember);
      }
      s.cursor = page.cursor;
      s.done = !page.cursor || !page.entries.length;
      s.loading = false;
      appendEntries(fresh, s);
      // the sentinel may still be on screen; re-observing re-checks it
      if (!s.done) requestAnimationFrame(observe);
    } catch (err) {
      s.loading = false;
      s.error = err;
      renderStatus();
    }
  }

  // ---------------------------------------------------------- rendering

  function showTab() {
    for (const t of tabsEl.querySelectorAll('.tab')) t.setAttribute('aria-selected', String(t.dataset.tab === active));
    renderTabBody();
    const s = state[tabKey()];
    if (!s || (!s.entries.length && !s.done)) loadMore();
  }

  function renderTabBody() {
    const s = state[tabKey()];
    const isMedia = active === 'media';
    render(body, html`
      ${isMedia
        ? html`<div class="filters" role="group" aria-label="Media type">
            ${MEDIA_FILTERS.map(([k, label]) => html`<button type="button" class="chip" data-filter="${k}" aria-pressed="${String(k === mediaFilter)}">${label}</button>`)}
            <span class="grow"></span>
            <button type="button" class="chip" data-select aria-pressed="${String(selecting)}">${selecting ? 'Done' : 'Select'}</button>
          </div>
          <div class="grid ${selecting ? 'selecting' : ''}" data-grid></div>`
        : html`<div data-list></div>`}
      <div data-status></div>
      <div data-sentinel style="height:1px"></div>
    `);
    if (s?.pinned && active === 'posts') body.querySelector('[data-list]').insertAdjacentHTML('beforeend', postView(s.pinned, { pinned: true }).toString());
    if (s?.entries.length) appendEntries(s.entries, s);
    else renderStatus();
    observe();
  }

  function appendEntries(entries, s) {
    if (active === 'media') {
      const grid = body.querySelector('[data-grid]');
      if (!grid) return;
      grid.insertAdjacentHTML('beforeend', entries.filter((e) => e.kind === 'post' && e.post.media.length).map((e) => cell(e.post, selected.has(e.post.id)).toString()).join(''));
      revealImages(grid);
    } else {
      const list = body.querySelector('[data-list]');
      if (!list) return;
      const pinnedId = s.pinned?.id;
      const chunks = entries.map((e) => {
        if (e.kind === 'thread') return e.posts.map((p, i) => postView(p, { joinedAbove: i > 0, joinedBelow: i < e.posts.length - 1, inThread: i > 0 }).toString()).join('');
        if (active === 'posts' && e.post.id === pinnedId) return '';
        return postView(e.post).toString();
      });
      list.insertAdjacentHTML('beforeend', chunks.join(''));
      revealImages(list);
      watchGifs(list);
    }
    renderStatus();
  }

  function renderStatus() {
    const slot = body.querySelector('[data-status]');
    if (!slot) return;
    const s = state[tabKey()];
    if (!s || s.loading) return render(slot, spinner());
    if (s.error) {
      const copy = errorCopy(s.error);
      return render(slot, html`<div class="timeline-empty"><h3>${copy.title}</h3><p>${copy.body}</p>
        <div style="margin-top:20px">${copy.session
          ? html`<a class="btn btn-primary" href="/settings/session">Add X session</a>`
          : html`<button type="button" class="btn btn-primary" data-again>Try again</button>`}</div></div>`);
    }
    const count = active === 'media' ? s.posts.filter((p) => p.media.length).length : s.entries.length + (s.pinned ? 1 : 0);
    if (s.done && !count) {
      const [title, text] = (user.protected
        ? () => ['These posts are protected', `Only approved followers can see @${user.screenName}’s posts.`]
        : EMPTY[tabKey()] || EMPTY.posts)(user.screenName);
      return render(slot, html`<div class="timeline-empty"><h3>${title}</h3><p>${text}</p></div>`);
    }
    if (s.done && count) return render(slot, html`<div class="end-row">${active === 'media' ? `${count} posts with media` : 'You’re all caught up'}</div>`);
    render(slot, '');
  }

  function observe() {
    observer?.disconnect();
    const sentinel = body.querySelector('[data-sentinel]');
    if (!sentinel || !('IntersectionObserver' in window)) return;
    observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) loadMore();
    }, { rootMargin: '700px 0px' });
    observer.observe(sentinel);
  }

  function flatItems() {
    const s = state[tabKey()];
    if (!s) return [];
    if (active !== 'media') return null;
    return s.posts.filter((p) => p.media.length).flatMap((p) => p.media.map((_, index) => ({ post: p, index })));
  }

  // ---------------------------------------------------------- selection

  function setSelecting(on) {
    selecting = on;
    if (!on) selected.clear();
    body.querySelector('[data-grid]')?.classList.toggle('selecting', on);
    body.querySelectorAll('.cell.selected').forEach((c) => !on && c.classList.remove('selected'));
    const chip = body.querySelector('[data-select]');
    if (chip) {
      chip.setAttribute('aria-pressed', String(on));
      chip.textContent = on ? 'Done' : 'Select';
    }
    selBar.classList.toggle('open', on);
    document.querySelector('.tabbar')?.classList.toggle('away', on);
    updateSelection();
  }

  function updateSelection() {
    const files = [...selected].reduce((n, id) => n + (registry.get(id)?.media.length || 0), 0);
    selBar.querySelector('.count b').textContent = selected.size ? `${selected.size} selected` : 'Tap to select';
    selBar.querySelector('.count small').textContent = selected.size ? `${files} ${files === 1 ? 'file' : 'files'}` : '';
    selBar.querySelector('[data-sel="download"]').disabled = !selected.size;
  }

  function toggleCell(c) {
    const id = c.dataset.cell;
    if (selected.has(id)) selected.delete(id);
    else selected.add(id);
    c.classList.toggle('selected', selected.has(id));
    updateSelection();
  }

  on(selBar, 'click', '[data-sel]', (e, btn) => {
    const what = btn.dataset.sel;
    if (what === 'cancel') return setSelecting(false);
    if (what === 'all') {
      body.querySelectorAll('.cell').forEach((c) => {
        selected.add(c.dataset.cell);
        c.classList.add('selected');
      });
      return updateSelection();
    }
    if (what === 'download') {
      const items = [...selected].flatMap((id) => {
        const p = registry.get(id);
        return p ? p.media.map((_, index) => ({ post: p, index })) : [];
      });
      downloadZip(items, `${user.screenName}_media_${items.length}`);
      setSelecting(false);
    }
  });

  // ---------------------------------------------------------- bulk save

  async function saveNewest(n) {
    const key = tabKey();
    const t = toast(`Collecting media from @${user.screenName}…`, { progress: true });
    let s = (state[key] ??= { entries: [], posts: [], cursor: null, done: false, loading: false, error: null });
    const count = () => s.posts.filter((p) => p.media.length).reduce((k, p) => k + p.media.length, 0);
    let guard = 0;
    while (count() < n && !s.done && guard++ < 40) {
      if (s.loading) await new Promise((r) => setTimeout(r, 250));
      else await loadMore();
      s = state[key];
      if (s.error) break;
      t.update(`Collecting media… ${Math.min(count(), n)} of ${n}`, Math.min(1, count() / n));
    }
    t.dismiss();
    if (s.error) return toastError(errorCopy(s.error).body);
    const items = s.posts.filter((p) => p.media.length).flatMap((p) => p.media.map((_, index) => ({ post: p, index }))).slice(0, n);
    if (!items.length) return toastError('No media to save.');
    downloadZip(items, `${user.screenName}_${key === 'media' ? 'media' : key}_${items.length}`);
  }

  // ---------------------------------------------------------- events

  on(root, 'click', '[data-pa]', (e, el) => {
    const what = el.dataset.pa;
    if (!user) return;
    if (what === 'avatar' || what === 'banner') {
      e.preventDefault();
      const p = pseudoPost(user, what);
      import('../components/viewer.js').then(({ openViewer }) => openViewer(p, 0));
      return;
    }
    if (what === 'images') {
      openSheet({
        title: 'Profile photos',
        subtitle: `@${user.screenName}`,
        items: [
          { icon: 'person', label: 'Download profile photo', hint: 'Original size', onSelect: () => downloadMedia(pseudoPost(user, 'avatar'), 0) },
          ...(user.banner ? [{ icon: 'photo', label: 'Download header photo', hint: '1500 × 500', onSelect: () => downloadMedia(pseudoPost(user, 'banner'), 0) }] : []),
          ...(user.banner
            ? [{
                icon: 'download',
                label: 'Download both as ZIP',
                onSelect: () => downloadZip([{ post: pseudoPost(user, 'avatar'), index: 0 }, { post: pseudoPost(user, 'banner'), index: 0 }], `${user.screenName}_profile`),
              }]
            : []),
        ],
      });
      return;
    }
    if (what === 'save') {
      const go = (fn) => () => {
        if (!me) return navigate('/settings/session');
        fn();
      };
      openSheet({
        title: 'Save media',
        subtitle: me ? `From @${user.screenName}’s ${mediaFilter === 'photos' ? 'photos' : mediaFilter === 'videos' ? 'videos' : 'media'}` : 'Needs an X session',
        items: [
          { icon: 'check-circle', label: 'Choose items', hint: 'Pick from the grid', onSelect: go(() => switchTab('media').then(() => setSelecting(true))) },
          'sep',
          { icon: 'download', label: 'Newest 20 as ZIP', onSelect: go(() => switchTab('media').then(() => saveNewest(20))) },
          { icon: 'download', label: 'Newest 50 as ZIP', onSelect: go(() => switchTab('media').then(() => saveNewest(50))) },
          { icon: 'download', label: 'Newest 100 as ZIP', onSelect: go(() => switchTab('media').then(() => saveNewest(100))) },
          { icon: 'download', label: 'Newest 250 as ZIP', hint: 'Takes a little while', onSelect: go(() => switchTab('media').then(() => saveNewest(250))) },
        ],
      });
      return;
    }
    if (what === 'more') {
      openSheet({
        title: user.name,
        subtitle: `@${user.screenName}`,
        items: [
          { icon: 'link', label: 'Copy link to profile', onSelect: () => copyText(`https://x.com/${user.screenName}`, 'Link copied') },
          { icon: 'copy', label: 'Copy username', onSelect: () => copyText(`@${user.screenName}`, 'Username copied') },
          ...(user.bio ? [{ icon: 'article', label: 'Copy bio', onSelect: () => copyText(user.bio, 'Bio copied') }] : []),
          { icon: 'key', label: 'Copy user ID', hint: user.id, onSelect: () => copyText(user.id, 'User ID copied') },
          ...(navigator.share ? [{ icon: 'share', label: 'Share profile…', onSelect: () => shareLink(`https://x.com/${user.screenName}`, `${user.name} on X`) }] : []),
          'sep',
          { icon: 'x', label: 'Open on X', href: `https://x.com/${user.screenName}`, external: true },
        ],
      });
    }
  });

  async function switchTab(next) {
    if (!user) return;
    if (selecting && next !== 'media') setSelecting(false);
    if (active !== next) {
      active = next;
      syncUrl();
      showTab();
      const tabsTop = tabsEl.getBoundingClientRect().top + window.scrollY - bar.offsetHeight;
      if (window.scrollY > tabsTop) window.scrollTo(0, tabsTop);
    }
  }

  on(tabsEl, 'click', '.tab', (e, t) => {
    e.preventDefault();
    switchTab(t.dataset.tab);
  });

  on(body, 'click', '[data-filter]', (e, chip) => {
    if (chip.dataset.filter === mediaFilter) return;
    mediaFilter = chip.dataset.filter;
    setSelecting(false);
    syncUrl();
    showTab();
  });
  on(body, 'click', '[data-select]', () => setSelecting(!selecting));
  on(body, 'click', '[data-again]', () => {
    const s = state[tabKey()];
    if (s) {
      s.error = null;
      s.done = false;
    }
    loadMore();
  });
  on(body, 'click', '.cell', (e, c) => {
    if (selecting) return toggleCell(c);
    const post = registry.get(c.dataset.cell);
    if (!post) return;
    import('../components/viewer.js').then(({ openViewer }) => openViewer(post, 0, { items: flatItems() }));
  });
  on(body, 'keydown', '.cell', (e, c) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      c.click();
    }
  });
  on(body, 'contextmenu', '.cell', (e, c) => {
    const post = registry.get(c.dataset.cell);
    if (!post) return;
    e.preventDefault();
    mediaMenu(post, 0);
  });

  // long-press on a cell starts selection mode
  let pressTimer = null;
  on(body, 'pointerdown', '.cell', (e, c) => {
    if (e.pointerType !== 'touch' || selecting) return;
    pressTimer = setTimeout(() => {
      setSelecting(true);
      toggleCell(c);
      pressTimer = 'fired';
      navigator.vibrate?.(10);
    }, 480);
  });
  const cancelPress = () => {
    if (pressTimer && pressTimer !== 'fired') clearTimeout(pressTimer);
  };
  body.addEventListener('pointerup', cancelPress);
  body.addEventListener('pointercancel', cancelPress);
  body.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') cancelPress();
  });
  body.addEventListener(
    'click',
    (e) => {
      if (pressTimer === 'fired') {
        pressTimer = null;
        e.stopPropagation();
        e.preventDefault();
      }
    },
    true,
  );

  window.addEventListener('scroll', onScroll, { passive: true });
  loadUser();

  return {
    suspend() {
      window.removeEventListener('scroll', onScroll);
      observer?.disconnect();
      if (selecting) setSelecting(false);
    },
    resume() {
      window.addEventListener('scroll', onScroll, { passive: true });
      onScroll();
      observe();
    },
    destroy() {
      window.removeEventListener('scroll', onScroll);
      observer?.disconnect();
      unwire();
    },
  };
}
