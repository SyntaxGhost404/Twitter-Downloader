import { html, el } from '../lib/dom.js';

const host = () => document.getElementById('toasts');

// toast('Copied to clipboard')
// toast('Download started', { action: { label: 'View', href: '/downloads' } })
export function toast(message, { action, error = false, duration = 3200, progress = false } = {}) {
  const node = el(html`<div class="toast ${error ? 'error' : ''}">
    <span class="toast-msg">${message}</span>
    ${progress ? html`<span class="progress"><i></i></span>` : ''}
    ${action ? (action.href ? html`<a class="toast-action" href="${action.href}">${action.label}</a>` : html`<button class="toast-action" type="button">${action.label}</button>`) : ''}
  </div>`);
  const container = host();
  while (container.children.length >= 3) container.firstElementChild.remove();
  container.append(node);

  let timer = null;
  const dismiss = () => {
    clearTimeout(timer);
    if (!node.isConnected) return;
    node.classList.add('leaving');
    node.addEventListener('animationend', () => node.remove(), { once: true });
  };
  const arm = (ms) => {
    clearTimeout(timer);
    if (ms) timer = setTimeout(dismiss, ms);
  };
  if (action?.onClick) {
    node.querySelector('.toast-action').addEventListener('click', () => {
      action.onClick();
      dismiss();
    });
  } else if (action?.href) {
    node.querySelector('.toast-action').addEventListener('click', dismiss);
  }
  arm(progress ? 0 : duration);

  return {
    dismiss,
    update(text, ratio) {
      node.querySelector('.toast-msg').textContent = text;
      const bar = node.querySelector('.progress i');
      if (bar && ratio != null) bar.style.width = `${Math.round(ratio * 100)}%`;
    },
    done(text, ms = duration) {
      if (text) node.querySelector('.toast-msg').textContent = text;
      node.querySelector('.progress')?.remove();
      arm(ms);
    },
  };
}

export function toastError(message) {
  return toast(message, { error: true, duration: 4500 });
}
