import { html, render } from '../lib/dom.js';
import { topbar } from './shared.js';
import { goBack } from '../router.js';

export async function mount(root) {
  render(root, html`${topbar({ title: 'Page not found' })}<div class="error-page">
    <h2>Hmm…this page doesn’t exist.</h2>
    <p>Try searching for something else.</p>
    <a class="btn btn-primary btn-lg" href="/search">Search</a>
  </div>`);
  root.querySelector('[data-back]').addEventListener('click', () => goBack());
  document.title = 'Page not found · Snag';
}
