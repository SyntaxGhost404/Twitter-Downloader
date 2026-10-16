import { html, render, icon, on } from '../lib/dom.js';
import { settings, history, downloads, SCALES } from '../lib/store.js';
import { api } from '../api.js';
import { avatar, nameBlock, postView } from '../components/post.js';
import { toast, toastError } from '../components/toast.js';
import { confirmDialog } from '../components/sheet.js';
import { fileName } from '../lib/download.js';
import { navigate, goBack } from '../router.js';
import { topbar } from './shared.js';
import { full } from '../lib/format.js';

const chevron = icon('chevron-right', 'chev');

// ------------------------------------------------------------ index

function indexPage(status) {
  const me = status?.session?.viewer;
  return html`${topbar({ title: 'Settings', back: false })}
    <section class="settings-section">
      <h2>Your account</h2>
      <p>Snag reads X with a session from your own browser. Without one it runs in guest mode.</p>
      <a class="setting" href="/settings/session">
        ${me ? avatar(me, '', false) : html`<span class="avatar"><img src="/img/avatar-default.svg" alt=""></span>`}
        <span class="setting-main">
          ${me ? html`<b>${nameBlock(me)}</b><small>@${me.screenName} · session from ${status.session.source}</small>` : html`<b>Guest mode</b><small>${status?.session?.error || 'Add an X session to unlock media grids, replies and search'}</small>`}
        </span>
        ${chevron}
      </a>
    </section>
    <section class="settings-section">
      <h2>Preferences</h2>
      <a class="setting" href="/settings/display">${icon('paintbrush')}<span class="setting-main"><b>Display</b><small>Background, accent color and text size</small></span>${chevron}</a>
      <a class="setting" href="/settings/downloads">${icon('download')}<span class="setting-main"><b>Downloads</b><small>File names, video quality and sensitive media</small></span>${chevron}</a>
    </section>
    <section class="settings-section">
      <h2>Data on this device</h2>
      <button type="button" class="setting" data-clear="history">${icon('history')}<span class="setting-main"><b>Clear recently viewed</b><small>${history.all().length} items</small></span></button>
      <button type="button" class="setting" data-clear="downloads">${icon('trash')}<span class="setting-main"><b>Clear download history</b><small>${downloads.all().length} items · files stay on your device</small></span></button>
      <button type="button" class="setting" data-clear="settings">${icon('reload')}<span class="setting-main"><b>Reset preferences</b><small>Theme, file names and other options</small></span></button>
    </section>
    <section class="settings-section" style="border-bottom:0">
      <a class="setting" href="/settings/about">${icon('info')}<span class="setting-main"><b>About Snag</b><small>Version, assets and rate limits</small></span>${chevron}</a>
    </section>`;
}

// ------------------------------------------------------------ session

function sessionPage(status) {
  const s = status?.session || {};
  const me = s.viewer;
  return html`${topbar({ title: 'X session', subtitle: me ? `@${me.screenName}` : 'Guest mode' })}
    ${me
      ? html`<div class="account-card">${avatar(me, '', false)}<div class="setting-main"><b>${nameBlock(me)}</b><small class="muted">@${me.screenName} · from ${s.source}</small></div></div>`
      : s.active
        ? html`<div class="guest-banner">${icon('error')}<div><b>The saved session isn’t working</b><p>${s.error || 'X rejected the cookies.'} Paste a fresh set below.</p></div></div>`
        : html`<div class="guest-banner">${icon('info')}<div><b>Running in guest mode</b><p>Single posts and profile headers work. Media grids, profile timelines, replies and account search need a session.</p></div></div>`}
    <section class="settings-section">
      <h2>${me ? 'Replace session' : 'Add a session'}</h2>
      <p>Paste the cookies of a logged-in x.com tab. Any of these formats works: a cookie-editor JSON export, a <code>name=value; …</code> header, or a Netscape <code>cookies.txt</code>.</p>
      ${s.editable === false
        ? html`<p class="field-help">Session changes are turned off on this server (ALLOW_SESSION_EDITS=0).</p>`
        : html`<label class="field"><span>Cookies</span><textarea data-cookies spellcheck="false" autocomplete="off" placeholder='[{"name":"auth_token","value":"…"},{"name":"ct0","value":"…"}]'></textarea></label>
          <p class="field-help">Only <code>auth_token</code> is strictly required; <code>ct0</code> and <code>twid</code> help. They are stored on this server in <code>data/session.json</code> and never sent back to the browser.</p>
          <div class="form-actions">
            <button type="button" class="btn btn-primary btn-lg" data-save>Save session</button>
            ${s.active && s.source === 'saved session' ? html`<button type="button" class="btn btn-danger btn-lg" data-remove>Remove</button>` : ''}
          </div>`}
    </section>
    <section class="settings-section" style="border-bottom:0">
      <h2>How to get the cookies</h2>
      <div class="prose">
        <ol>
          <li>Log in to <b>x.com</b> in a desktop browser.</li>
          <li>Open a cookie editor extension on that tab and choose <b>Export → JSON</b>, or open DevTools → Application → Cookies → https://x.com.</li>
          <li>Paste the export here, or copy at least <b>auth_token</b> and <b>ct0</b> as <code>auth_token=…; ct0=…</code>.</li>
        </ol>
        <p>Logging out of x.com in that browser ends the session, and you’ll need to paste new cookies. Treat them like a password: anyone who has them can use the account.</p>
      </div>
    </section>`;
}

// ------------------------------------------------------------ display

const ACCENTS = [
  ['blue', '#1d9bf0'],
  ['yellow', '#ffd400'],
  ['pink', '#f91880'],
  ['purple', '#7856ff'],
  ['orange', '#ff7a00'],
  ['green', '#00ba7c'],
];
const THEMES = [
  ['light', 'Default'],
  ['dim', 'Dim'],
  ['dark', 'Lights out'],
];

const SAMPLE_TEXT = 'Everything you see here follows the display settings below: background, accent color and text size. #Snag';
const TAG_AT = Array.from(SAMPLE_TEXT.slice(0, SAMPLE_TEXT.indexOf('#Snag'))).length;
const SAMPLE = {
  id: 'preview',
  author: { screenName: 'snag', name: 'Snag', avatar: '/img/icon-192.png', verified: 'blue' },
  createdAt: new Date(Date.now() - 35 * 60_000).toISOString(),
  text: SAMPLE_TEXT,
  entities: [{ type: 'hashtag', start: TAG_AT, end: TAG_AT + 5, tag: 'Snag' }],
  stats: { replies: 12, reposts: 48, quotes: 3, likes: 1204, views: 52_300, bookmarks: 7 },
  media: [],
};

function displayPage() {
  const scale = settings.get('scale');
  return html`${topbar({ title: 'Display' })}
    <section class="settings-section" style="border-bottom:0">
      <p style="padding-top:12px">Manage your font size, color and background. These settings are saved in this browser.</p>
      <div class="display-preview">${postView(SAMPLE)}</div>
      <h2>Font size</h2>
      <div class="scale">
        <span class="aa-sm">Aa</span>
        <div class="scale-track"><div class="scale-stops">
          ${SCALES.map((_, i) => html`<button type="button" data-scale="${i}" aria-pressed="${String(i === scale)}" aria-label="Text size ${i + 1} of ${SCALES.length}"></button>`)}
        </div></div>
        <span class="aa-lg">Aa</span>
      </div>
      <h2>Color</h2>
      <div class="swatches" role="radiogroup" aria-label="Accent color">
        ${ACCENTS.map(([k, c]) => html`<button type="button" class="swatch" data-v="${k}" style="background:${c}" aria-pressed="${String(settings.get('accent') === k)}" aria-label="${k}">${icon('check')}</button>`)}
      </div>
      <h2>Background</h2>
      <div class="themes" role="radiogroup" aria-label="Background">
        ${THEMES.map(([k, label]) => html`<button type="button" class="theme-opt" data-v="${k}" aria-pressed="${String(settings.get('theme') === k)}"><i>${icon('check')}</i>${label}</button>`)}
      </div>
    </section>`;
}

// ------------------------------------------------------------ downloads

const EXAMPLE_POST = {
  id: '2110094874024219133',
  createdAt: '2026-10-13T19:46:36.000Z',
  author: { screenName: 'NASA', name: 'NASA' },
  media: [{ type: 'video', ext: 'mp4', id: '2110094814733651969', width: 1920, height: 1080 }, { type: 'photo', ext: 'jpg' }],
};

function downloadsPage() {
  const tpl = settings.get('filename');
  return html`${topbar({ title: 'Downloads' })}
    <section class="settings-section">
      <h2>File names</h2>
      <label class="field"><span>Name pattern</span><input data-tpl value="${tpl}" spellcheck="false" autocomplete="off"></label>
      <p class="field-help">Example: <code data-example>${fileName(EXAMPLE_POST, EXAMPLE_POST.media[0], 0)}</code></p>
      <p class="field-help">Tokens: <code>{user}</code> <code>{name}</code> <code>{id}</code> <code>{n}</code> <code>{total}</code> <code>{date}</code> <code>{time}</code> <code>{type}</code> <code>{media}</code> <code>{res}</code></p>
      <div class="form-actions"><button type="button" class="btn btn-outline" data-tpl-reset>Use default</button></div>
    </section>
    <section class="settings-section">
      <h2>Video quality</h2>
      <p>Used by the quick download buttons. The media panel on a post always lets you pick.</p>
      <label class="field"><span>Download</span>
        <select data-pref="quality">
          ${[['best', 'Highest available'], ['720', 'Up to 720p'], ['small', 'Smallest file']].map(([v, l]) => html`<option value="${v}" ${settings.get('quality') === v ? 'selected' : ''}>${l}</option>`)}
        </select>${icon('chevron-down', 'chev')}
      </label>
    </section>
    <section class="settings-section" style="border-bottom:0">
      <h2>Browsing</h2>
      <label class="setting">${icon('eye-off')}<span class="setting-main"><b>Blur sensitive media</b><small>Media X marks as sensitive stays covered until you tap Show</small></span>
        <span class="switch"><input type="checkbox" data-switch="sensitive" ${settings.get('sensitive') === 'blur' ? 'checked' : ''}><i></i></span></label>
      <label class="setting">${icon('gif')}<span class="setting-main"><b>Autoplay GIFs</b><small>Play GIFs in timelines while they’re on screen</small></span>
        <span class="switch"><input type="checkbox" data-switch="autoplayGifs" ${settings.get('autoplayGifs') ? 'checked' : ''}><i></i></span></label>
      <label class="field"><span>Open profiles on</span>
        <select data-pref="defaultTab">
          ${[['media', 'Media'], ['posts', 'Posts']].map(([v, l]) => html`<option value="${v}" ${settings.get('defaultTab') === v ? 'selected' : ''}>${l}</option>`)}
        </select>${icon('chevron-down', 'chev')}
      </label>
    </section>`;
}

// ------------------------------------------------------------ about

function aboutPage(status) {
  const limits = Object.entries(status?.limits || {}).sort((a, b) => a[1].remaining / a[1].limit - b[1].remaining / b[1].limit);
  const a = status?.assets;
  return html`${topbar({ title: 'About Snag' })}
    <section class="settings-section">
      <dl class="kv">
        <dt>Version</dt><dd>${status?.app?.version || '–'}</dd>
        <dt>Icons and type</dt><dd>${a ? `X for Android ${a.version}` : 'Bundled fallback set'}</dd>
        <dt>Session</dt><dd>${status?.session?.viewer ? `@${status.session.viewer.screenName}` : 'Guest'}</dd>
        <dt>GIF conversion</dt><dd>${status?.features?.gif ? 'Available (ffmpeg)' : 'Unavailable'}</dd>
      </dl>
    </section>
    ${limits.length
      ? html`<section class="settings-section">
          <h2>Rate limits</h2>
          <p>Requests left in X’s current 15-minute windows.</p>
          <dl class="kv">${limits.map(([op, l]) => html`<dt>${op}</dt><dd>${full(l.remaining)} / ${full(l.limit)}</dd>`)}</dl>
        </section>`
      : ''}
    <section class="settings-section" style="border-bottom:0">
      <div class="prose">
        <p>Snag is a personal tool. It isn’t affiliated with or endorsed by X Corp. Respect the rights of the people whose work you save.</p>
        <p>Keyboard: <code>/</code> focuses the main field, <code>←</code> <code>→</code> move through media, <code>D</code> downloads in the viewer, <code>Esc</code> closes.</p>
      </div>
    </section>`;
}

// ------------------------------------------------------------ mount

export async function mount(root, params) {
  const page = params.page || 'index';
  let status = null;
  try {
    status = await api.status(page === 'about' || page === 'session' || page === 'index');
  } catch {
    // offline: pages still render with what they have
  }

  const draw = () => {
    switch (page) {
      case 'session':
        return render(root, sessionPage(status));
      case 'display':
        return render(root, displayPage());
      case 'downloads':
        return render(root, downloadsPage());
      case 'about':
        return render(root, aboutPage(status));
      case 'index':
        return render(root, indexPage(status));
      default:
        navigate('/settings', { replace: true });
    }
  };
  draw();
  document.title = 'Settings · Snag';

  on(root, 'click', '[data-back]', () => goBack('/settings'));

  // display
  on(root, 'click', '[data-scale]', (e, b) => {
    settings.set('scale', Number(b.dataset.scale));
    root.querySelectorAll('[data-scale]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });
  on(root, 'click', '.swatch', (e, b) => {
    settings.set('accent', b.dataset.v);
    root.querySelectorAll('.swatch').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });
  on(root, 'click', '.theme-opt', (e, b) => {
    settings.set('theme', b.dataset.v);
    root.querySelectorAll('.theme-opt').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  });

  // downloads
  on(root, 'input', '[data-tpl]', (e, input) => {
    const v = input.value.trim() || '{user}_{id}_{n}';
    settings.set('filename', v);
    root.querySelector('[data-example]').textContent = fileName(EXAMPLE_POST, EXAMPLE_POST.media[0], 0);
  });
  on(root, 'click', '[data-tpl-reset]', () => {
    settings.set('filename', '{user}_{id}_{n}');
    root.querySelector('[data-tpl]').value = '{user}_{id}_{n}';
    root.querySelector('[data-example]').textContent = fileName(EXAMPLE_POST, EXAMPLE_POST.media[0], 0);
  });
  on(root, 'change', '[data-pref]', (e, sel) => settings.set(sel.dataset.pref, sel.value));
  on(root, 'change', '[data-switch]', (e, input) => {
    const key = input.dataset.switch;
    settings.set(key, key === 'sensitive' ? (input.checked ? 'blur' : 'show') : input.checked);
  });

  // data
  on(root, 'click', '[data-clear]', async (e, b) => {
    const what = b.dataset.clear;
    const copy = {
      history: ['Clear recently viewed?', 'Posts and profiles you opened will disappear from Home.'],
      downloads: ['Clear download history?', 'Files you already saved stay on your device.'],
      settings: ['Reset preferences?', 'Theme, accent, text size, file names and other options go back to their defaults.'],
    }[what];
    if (!(await confirmDialog({ title: copy[0], body: copy[1], confirm: 'Clear', danger: true }))) return;
    if (what === 'history') history.clear();
    if (what === 'downloads') downloads.clear();
    if (what === 'settings') settings.reset();
    toast('Done');
    draw();
  });

  // session
  on(root, 'click', '[data-save]', async (e, btn) => {
    const value = root.querySelector('[data-cookies]').value.trim();
    if (!value) return toastError('Paste your cookies first.');
    btn.disabled = true;
    btn.textContent = 'Checking…';
    try {
      const r = await api.saveSession(value);
      status = await api.status(true);
      toast(`Signed in as @${r.viewer.screenName}`);
      draw();
    } catch (err) {
      toastError(err.message);
      btn.disabled = false;
      btn.textContent = 'Save session';
    }
  });
  on(root, 'click', '[data-remove]', async () => {
    if (!(await confirmDialog({ title: 'Remove the saved session?', body: 'Snag goes back to guest mode until you add cookies again.', confirm: 'Remove', danger: true }))) return;
    try {
      await api.clearSession();
      status = await api.status(true);
      toast('Session removed');
      draw();
    } catch (err) {
      toastError(err.message);
    }
  });

  return {};
}
