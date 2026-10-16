import { html, render, icon, on } from '../lib/dom.js';
import { relative } from '../lib/format.js';
import { downloads } from '../lib/store.js';
import { openSheet, confirmDialog } from '../components/sheet.js';
import { copyText, redownload, entryHref } from '../lib/download.js';
import { topbar } from './shared.js';
import { navigate } from '../router.js';

const KIND = { photo: 'Photo', video: 'Video', gif: 'GIF', zip: 'ZIP archive' };

function row(d) {
  const kind = KIND[d.kind] || 'File';
  // older entries stored the kind again as their detail ("GIF · GIF")
  const detail = d.detail && d.detail.toLowerCase() !== kind.toLowerCase() ? d.detail : null;
  return html`<div class="row" data-key="${d.key}">
    <span class="dl-thumb" style="width:52px;height:52px">
      ${d.thumb ? html`<img src="${d.thumb}" alt="" loading="lazy">` : ''}
      ${d.kind === 'zip' ? html`<span class="tile-badge">ZIP</span>` : d.kind !== 'photo' ? html`<span class="tile-badge">${d.kind === 'gif' ? 'GIF' : 'VID'}</span>` : ''}
    </span>
    <div class="row-main">
      <div class="row-title" style="font-weight:700"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${d.name}</span></div>
      <div class="row-sub">${[kind, detail, d.screenName ? `@${d.screenName}` : null, Date.now() - d.at < 60_000 ? 'Just now' : relative(new Date(d.at).toISOString())].filter(Boolean).join(' · ')}</div>
    </div>
    ${d.kind !== 'zip'
      ? html`<a class="icon-btn" href="${entryHref(d)}" download="${d.name}" data-native data-again aria-label="Download again" title="Download again">${icon('download')}</a>`
      : ''}
    <button type="button" class="icon-btn" data-more aria-label="More">${icon('more')}</button>
  </div>`;
}

function list() {
  const items = downloads.all();
  if (!items.length) {
    return html`<div class="empty">
      <h2>Nothing saved yet</h2>
      <p>Photos, videos and GIFs you download show up here, so you can grab them again later.</p>
      <a class="btn btn-primary btn-lg" href="/">Find something</a>
    </div>`;
  }
  return html`${items.map(row)}<p class="field-help" style="margin-top:16px">This list lives in your browser. Files themselves are wherever your browser saves downloads.</p>`;
}

export async function mount(root) {
  render(root, html`${topbar({
    title: 'Downloads',
    back: false,
    right: html`<button type="button" class="icon-btn" data-clear aria-label="Clear download history" title="Clear history">${icon('trash')}</button>`,
  })}<section data-list>${list()}</section>`);
  const box = root.querySelector('[data-list]');
  const refresh = () => render(box, list());
  const unsub = downloads.subscribe(refresh);

  root.querySelector('[data-clear]').addEventListener('click', async () => {
    if (!downloads.all().length) return;
    if (await confirmDialog({ title: 'Clear download history?', body: 'Files you already saved stay on your device.', confirm: 'Clear', danger: true })) downloads.clear();
  });

  // the link stays a real file link (long-press, copy address); a tap gets the
  // same checks and toasts as any other download
  on(box, 'click', '[data-again]', (e, link) => {
    const d = downloads.all().find((x) => x.key === link.closest('[data-key]').dataset.key);
    if (!d) return;
    e.preventDefault();
    redownload(d);
  });

  on(box, 'click', '[data-more]', (e, btn) => {
    const key = btn.closest('[data-key]').dataset.key;
    const d = downloads.all().find((x) => x.key === key);
    if (!d) return;
    openSheet({
      title: d.name,
      items: [
        ...(d.postId && !String(d.postId).includes('-') ? [{ icon: 'article', label: 'Open post', onSelect: () => navigate(`/${d.screenName || 'i'}/status/${d.postId}`) }] : []),
        ...(d.screenName ? [{ icon: 'person', label: `View @${d.screenName}`, onSelect: () => navigate(`/${d.screenName}`) }] : []),
        ...(d.kind !== 'zip' ? [{ icon: 'link', label: 'Copy file link', onSelect: () => copyText(d.url, 'Link copied') }] : []),
        'sep',
        { icon: 'trash', label: 'Remove from list', danger: true, onSelect: () => downloads.remove(d.key) },
      ],
    });
  });

  return { destroy: unsub, resume: refresh };
}
