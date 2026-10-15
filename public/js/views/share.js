// Web Share Target: the installed app receives links shared from X here.

import { html, render, spinner } from '../lib/dom.js';
import { api } from '../api.js';
import { navigate } from '../router.js';
import { topbar } from './shared.js';

export async function mount(root, params, { url }) {
  render(root, html`${topbar({ title: 'Opening link', back: false })}${spinner()}`);
  const incoming = [url.searchParams.get('url'), url.searchParams.get('text'), url.searchParams.get('title')].filter(Boolean).join(' ');
  const links = incoming.match(/https?:\/\/\S+/g) || [];
  const ids = [...new Set(links.map((l) => /\/status\/(\d+)/.exec(l)?.[1]).filter(Boolean))];
  if (ids.length > 1) return navigate(`/batch?ids=${ids.join(',')}`, { replace: true });
  try {
    const r = await api.resolve(links[0] || incoming);
    if (r.type === 'post') return navigate(`/${r.screenName || 'i'}/status/${r.id}`, { replace: true });
    if (r.type === 'user' && r.screenName) return navigate(`/${r.screenName}`, { replace: true });
  } catch {
    // fall through to the message below
  }
  render(root, html`${topbar({ title: 'Snag', back: false })}<div class="error-page">
    <h2>That didn’t look like a link to X</h2>
    <p>Share a post or a profile from the X app, or paste the link on the home screen.</p>
    <a class="btn btn-primary btn-lg" href="/">Go home</a>
  </div>`);
}
