// Several post links at once: load them all, download everything together.

import { html, render, icon, revealImages } from '../lib/dom.js';
import { plural } from '../lib/format.js';
import { api } from '../api.js';
import { postView, postSkeleton } from '../components/post.js';
import { wirePosts } from '../components/menus.js';
import { watchGifs } from '../components/player.js';
import { downloadZip } from '../lib/download.js';
import { rememberPost } from '../lib/store.js';
import { goBack } from '../router.js';
import { topbar } from './shared.js';

async function pool(items, size, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

export async function mount(root, params, { url }) {
  const ids = [...new Set((url.searchParams.get('ids') || '').split(',').filter((x) => /^\d{5,25}$/.test(x)))].slice(0, 50);
  render(root, html`${topbar({ title: `${ids.length} ${plural(ids.length, 'post')}`, subtitle: 'Loading…' })}
    <div class="dl-panel-head" style="border-bottom:1px solid var(--line);padding-bottom:14px" data-head>
      <div><h2>Batch</h2><p data-summary>Fetching posts…</p></div>
      <button type="button" class="btn btn-primary" data-all disabled>${icon('download')}<span>Download all</span></button>
    </div>
    <div data-list>${postSkeleton(Math.min(ids.length, 3))}</div>`);
  root.querySelector('[data-back]').addEventListener('click', () => goBack());
  const unwire = wirePosts(root);

  const results = await pool(ids, 3, (id) => api.post(id).then((r) => r.post).catch((err) => ({ failed: true, id, message: err.message })));
  const posts = results.filter((p) => p && !p.failed && !p.tombstone);
  posts.forEach(rememberPost);
  const items = posts.flatMap((p) => p.media.map((_, index) => ({ post: p, index })));
  const failed = results.filter((p) => p?.failed || p?.tombstone);

  const list = root.querySelector('[data-list]');
  render(list, html`${results.map((p) => (p.failed ? html`<div class="tombstone">Couldn’t load post ${p.id}: ${p.message}</div>` : postView(p)))}`);
  revealImages(list);
  watchGifs(list);
  root.querySelector('.topbar-title p').textContent = `${items.length} ${plural(items.length, 'file')}${failed.length ? ` · ${failed.length} failed` : ''}`;
  root.querySelector('[data-summary]').textContent = items.length
    ? `${items.length} ${plural(items.length, 'file')} from ${posts.length} ${plural(posts.length, 'post')}`
    : 'None of these posts have media.';
  const all = root.querySelector('[data-all]');
  all.disabled = !items.length;
  all.addEventListener('click', () => downloadZip(items, `snag_batch_${items.length}`));
  return { destroy: unwire };
}
