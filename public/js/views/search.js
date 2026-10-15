import { html, render, icon, on, spinner } from '../lib/dom.js';
import { searches } from '../lib/store.js';
import { api, errorCopy } from '../api.js';
import { avatar, nameBlock } from '../components/post.js';
import { navigate } from '../router.js';

const looksLikeLink = (q) => /^(https?:\/\/|www\.|(x|twitter|t)\.(com|co)\/)/i.test(q) || /^\d{5,25}$/.test(q);

function userRow(u) {
  return html`<a class="row" href="/${u.screenName}" data-remember="${u.screenName}">
    ${avatar(u, '', false)}
    <div class="row-main">
      <div class="row-title">${nameBlock(u)}</div>
      <div class="row-sub">@${u.screenName}</div>
    </div>
  </a>`;
}

function recent() {
  const items = searches.all();
  if (!items.length) {
    return html`<div class="empty">
      <h2>Find an account</h2>
      <p>Search by name or @username, or paste any link to a post or profile.</p>
    </div>`;
  }
  return html`<div class="list-head"><h2>Recent</h2><button type="button" class="btn btn-ghost" data-clear>Clear all</button></div>
    ${items.map((s) => html`<div class="row" role="link" tabindex="0" data-q="${s.key}">
      <span class="avatar" style="display:grid;place-items:center;background:transparent">${icon('history', 'ic-22')}</span>
      <div class="row-main"><div class="row-title">${s.key}</div></div>
      <button type="button" class="icon-btn sm" data-forget="${s.key}" aria-label="Remove">${icon('close', 'ic-18')}</button>
    </div>`)}`;
}

export async function mount(root, params, { url }) {
  render(root, html`<header class="topbar">
      <label class="search-field">
        ${icon('search', 'ic-18')}
        <input type="search" data-primary-input placeholder="Search accounts or paste a link" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" aria-label="Search">
        <button type="button" class="clear" hidden aria-label="Clear">${icon('close')}</button>
      </label>
    </header>
    <div data-results>${recent()}</div>`);

  const input = root.querySelector('input');
  const clear = root.querySelector('.clear');
  const results = root.querySelector('[data-results]');
  let timer = null;
  let controller = null;

  async function run() {
    const q = input.value.trim();
    clear.hidden = !q;
    controller?.abort();
    if (!q) return render(results, recent());

    const parts = [];
    if (looksLikeLink(q)) {
      parts.push(html`<button type="button" class="row" data-open>
        <span class="avatar" style="display:grid;place-items:center;background:var(--accent-soft);color:var(--accent)">${icon('link', 'ic-22')}</span>
        <div class="row-main"><div class="row-title">Open this link</div><div class="row-sub">${q}</div></div>
      </button>`);
      return render(results, parts);
    }
    const handle = q.replace(/^@/, '');
    if (/^[A-Za-z0-9_]{1,15}$/.test(handle)) {
      parts.push(html`<a class="row" href="/${handle}" data-remember="${handle}">
        <span class="avatar" style="display:grid;place-items:center;background:var(--accent-soft);color:var(--accent)">${icon('person', 'ic-22')}</span>
        <div class="row-main"><div class="row-title">Go to @${handle}</div></div>
      </a>`);
    }
    render(results, html`${parts}${spinner()}`);
    controller = new AbortController();
    try {
      const { users } = await api.searchUsers(q, controller.signal);
      render(results, html`${parts}${users.length ? users.map(userRow) : html`<div class="end-row">No accounts found for “${q}”.</div>`}`);
    } catch (err) {
      if (err.name === 'AbortError') return;
      const copy = errorCopy(err);
      render(results, html`${parts}<div class="timeline-empty"><h3>${copy.title}</h3><p>${copy.body}</p>
        ${copy.session ? html`<div style="margin-top:20px"><a class="btn btn-primary" href="/settings/session">Add X session</a></div>` : ''}</div>`);
    }
  }

  async function openLink() {
    const q = input.value.trim();
    try {
      const r = await api.resolve(q);
      if (r.type === 'post') navigate(`/${r.screenName || 'i'}/status/${r.id}`);
      else if (r.type === 'user' && r.screenName) navigate(`/${r.screenName}`);
      else render(results, html`<div class="end-row">That doesn’t look like a link to X.</div>`);
    } catch (err) {
      render(results, html`<div class="end-row">${err.message}</div>`);
    }
  }

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(run, 220);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    if (looksLikeLink(q)) return openLink();
    searches.add({ key: q, at: Date.now() });
    const first = results.querySelector('a.row');
    if (first) navigate(first.getAttribute('href'));
  });
  clear.addEventListener('click', () => {
    input.value = '';
    run();
    input.focus();
  });
  on(results, 'click', '[data-open]', openLink);
  on(results, 'click', '[data-remember]', () => {
    const q = input.value.trim();
    if (q) searches.add({ key: q, at: Date.now() });
  });
  on(results, 'click', '[data-q]', (e, row) => {
    if (e.target.closest('[data-forget]')) return;
    input.value = row.dataset.q;
    run();
  });
  on(results, 'click', '[data-forget]', (e, btn) => {
    e.stopPropagation();
    searches.remove(btn.dataset.forget);
    render(results, recent());
  });
  on(results, 'click', '[data-clear]', () => {
    searches.clear();
    render(results, recent());
  });

  const q = url.searchParams.get('q');
  if (q) {
    input.value = q;
    run();
  }
  setTimeout(() => input.focus({ preventScroll: true }), 60);
  return {
    destroy: () => controller?.abort(),
    resume: () => !input.value && render(results, recent()),
  };
}
