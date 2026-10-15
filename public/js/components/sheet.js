// Bottom sheets and confirmation dialogs in the X mobile style.

import { html, el, icon } from '../lib/dom.js';
import { pushOverlay, whenSettled } from './overlay.js';

const layer = () => document.getElementById('layer');

function mountOverlay(panel, { onClose } = {}) {
  const backdrop = el(html`<div class="backdrop"></div>`);
  layer().append(backdrop, panel);
  let finished = false;

  const teardown = () => {
    if (finished) return;
    finished = true;
    backdrop.classList.add('closing');
    panel.classList.add('closing');
    const remove = () => {
      backdrop.remove();
      panel.remove();
    };
    panel.addEventListener('animationend', remove, { once: true });
    setTimeout(remove, 260);
    onClose?.();
  };
  const release = pushOverlay(teardown);
  const close = () => {
    release();
    teardown();
  };
  backdrop.addEventListener('click', close);
  return close;
}

// items: [{ icon, label, hint, end, danger, onSelect, href }] or 'sep'
export function openSheet({ title, subtitle, items, footer = true }) {
  const panel = el(html`<div class="sheet" role="dialog" aria-modal="true" aria-label="${title || 'Options'}">
    <div class="sheet-grip"></div>
    ${title ? html`<div class="sheet-title"><h2>${title}</h2>${subtitle ? html`<p>${subtitle}</p>` : ''}</div>` : ''}
    <div class="sheet-items">
      ${items.map((it, i) =>
        it === 'sep'
          ? html`<div class="sheet-sep"></div>`
          : it.href
            ? html`<a class="sheet-item ${it.danger ? 'danger' : ''}" href="${it.href}" target="${it.external ? '_blank' : ''}" rel="noopener" data-i="${i}">${icon(it.icon)}<span>${it.label}${it.hint ? html`<small>${it.hint}</small>` : ''}</span>${it.end ? html`<span class="end">${it.end}</span>` : ''}</a>`
            : html`<button type="button" class="sheet-item ${it.danger ? 'danger' : ''}" data-i="${i}">${icon(it.icon)}<span>${it.label}${it.hint ? html`<small>${it.hint}</small>` : ''}</span>${it.end ? html`<span class="end">${it.end}</span>` : ''}</button>`,
      )}
    </div>
    ${footer ? html`<div class="sheet-foot"><button type="button" class="btn btn-outline btn-lg btn-block" data-cancel>Cancel</button></div>` : ''}
  </div>`);
  const close = mountOverlay(panel);
  panel.addEventListener('click', (e) => {
    if (e.target.closest('[data-cancel]')) return close();
    const node = e.target.closest('[data-i]');
    if (!node) return;
    const item = items[Number(node.dataset.i)];
    if (!item) return;
    if (item.href && !item.onSelect) {
      // let the link navigate, but get the sheet out of the way first
      close();
      return;
    }
    e.preventDefault();
    close();
    // run after the overlay's history entry is gone so navigation sticks
    whenSettled().then(() => item.onSelect?.());
  });
  requestAnimationFrame(() => panel.querySelector('.sheet-item')?.focus({ preventScroll: true }));
  close.panel = panel;
  return close;
}

export function confirmDialog({ title, body, confirm = 'Confirm', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    const panel = el(html`<div class="dialog" role="alertdialog" aria-modal="true" aria-label="${title}">
      <h2>${title}</h2>
      ${body ? html`<p>${body}</p>` : ''}
      <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-yes>${confirm}</button>
      <button type="button" class="btn btn-outline" data-no>Cancel</button>
    </div>`);
    const close = mountOverlay(panel, { onClose: () => whenSettled().then(() => resolve(answer)) });
    panel.querySelector('[data-yes]').addEventListener('click', () => {
      answer = true;
      close();
    });
    panel.querySelector('[data-no]').addEventListener('click', close);
    requestAnimationFrame(() => panel.querySelector('[data-no]').focus());
  });
}
