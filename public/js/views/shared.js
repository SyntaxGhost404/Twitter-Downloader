import { html, icon } from '../lib/dom.js';
import { errorCopy } from '../api.js';

export function brandMark() {
  return html`<a class="brand" href="/" aria-label="Snag home">
    <svg viewBox="0 0 24 24" aria-hidden="true"><g transform="translate(2.5 .7)" fill="currentColor"><path d="M13.6 2h3.2v12.2a6.4 6.4 0 0 1-12.8 0V11h3.2v3.2a3.2 3.2 0 0 0 6.4 0z"/><path d="M2.2 12.6 5.6 8.4l3.4 4.2z"/></g></svg>
  </a>`;
}

export function topbar({ title, subtitle, back = true, right = '', borderless = false } = {}) {
  return html`<header class="topbar ${borderless ? 'borderless' : ''}">
    ${back ? html`<button type="button" class="icon-btn" data-back aria-label="Back">${icon('back')}</button>` : ''}
    <div class="topbar-title">
      <h1>${title}</h1>
      ${subtitle ? html`<p>${subtitle}</p>` : ''}
    </div>
    ${right}
  </header>`;
}

export function errorBlock(err, { retry = true } = {}) {
  const copy = errorCopy(err);
  return html`<div class="error-page">
    <h2>${copy.title}</h2>
    <p>${copy.body}</p>
    ${copy.session ? html`<a class="btn btn-primary btn-lg" href="/settings/session">Open session settings</a>` : ''}
    ${retry && !copy.session && !copy.final ? html`<button type="button" class="btn btn-primary btn-lg" data-retry>Try again</button>` : ''}
    ${copy.final ? html`<a class="btn btn-primary btn-lg" href="/search">Search</a>` : ''}
    <a class="btn btn-outline btn-lg" href="/">Home</a>
  </div>`;
}

// Missing / suspended accounts keep the profile frame, the way X shows them.
export function missingProfile(handle, err) {
  const copy = errorCopy(err);
  return html`<div class="banner"></div>
    <div class="profile-head">
      <div class="profile-row"><div class="profile-avatar" style="cursor:default;background:var(--tertiary)"></div></div>
      <div class="profile-names"><h1><span>@${handle}</span></h1></div>
    </div>
    <div class="error-page" style="padding-top:40px">
      <h2>${copy.title}</h2>
      <p>${copy.body}</p>
      <a class="btn btn-primary btn-lg" href="/search">Search</a>
    </div>`;
}
