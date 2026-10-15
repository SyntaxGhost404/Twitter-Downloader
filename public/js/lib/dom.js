// Tiny templating: html`` escapes every interpolation unless it is wrapped
// in raw() or is the result of another html`` call.

class Raw {
  constructor(value) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

export const raw = (value) => new Raw(String(value ?? ''));

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

function piece(v) {
  if (v == null || v === false) return '';
  if (v instanceof Raw) return v.value;
  if (Array.isArray(v)) return v.map(piece).join('');
  return escape(v);
}

export function html(strings, ...values) {
  let out = strings[0];
  for (let i = 0; i < values.length; i++) out += piece(values[i]) + strings[i + 1];
  return new Raw(out);
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function render(target, content) {
  target.innerHTML = piece(content);
  return target;
}

export function fragment(content) {
  const t = document.createElement('template');
  t.innerHTML = piece(content);
  return t.content;
}

export function el(content) {
  return fragment(content).firstElementChild;
}

export function icon(name, cls = '') {
  return html`<svg class="ic ${cls}" aria-hidden="true"><use href="/icons.svg#${name}"/></svg>`;
}

// Delegated events: on(root, 'click', '[data-act]', (e, el) => …)
export function on(root, type, selector, handler, opts) {
  const fn = (e) => {
    const target = e.target.closest?.(selector);
    if (target && root.contains(target)) handler(e, target);
  };
  root.addEventListener(type, fn, opts);
  return () => root.removeEventListener(type, fn, opts);
}

export function spinner(cls = '') {
  return html`<div class="spinner ${cls}" role="progressbar" aria-label="Loading"><svg viewBox="0 0 32 32"><circle class="track" cx="16" cy="16" r="13"/><circle class="arc" cx="16" cy="16" r="13"/></svg></div>`;
}

// Fade images in once they decode instead of popping.
export function revealImages(root) {
  for (const img of root.querySelectorAll('img.loading')) {
    if (img.complete && img.naturalWidth) img.classList.remove('loading');
    else {
      img.addEventListener('load', () => img.classList.remove('loading'), { once: true });
      img.addEventListener('error', () => img.classList.remove('loading'), { once: true });
    }
  }
}

export function lockScroll(lock) {
  document.body.classList.toggle('locked', lock);
}

export const prefersReducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
