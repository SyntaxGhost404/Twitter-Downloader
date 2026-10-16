import { html, el } from '../lib/dom.js';

const host = () => document.getElementById('toasts');

// toast('Copied to clipboard')
// toast('Download started', { action: { label: 'View', href: '/downloads' } })
export function toast(message, { action, error = false, duration = 3200, progress = false } = {}) {
  const node = el(html`<div class="toast ${error ? 'error' : ''}">
    <span class="toast-msg">${message}</span>
    ${progress ? html`<span class="progress"><i></i></span>` : ''}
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
  const addAction = (a) => {
    if (!a || node.querySelector('.toast-action')) return;
    const btn = el(a.href ? html`<a class="toast-action" href="${a.href}">${a.label}</a>` : html`<button class="toast-action" type="button">${a.label}</button>`);
    btn.addEventListener('click', () => {
      a.onClick?.();
      dismiss();
    });
    node.append(btn);
  };
  addAction(action);
  arm(progress ? 0 : duration);

  return {
    dismiss,
    update(text, ratio) {
      node.querySelector('.toast-msg').textContent = text;
      const bar = node.querySelector('.progress i');
      if (bar && ratio != null) bar.style.width = `${Math.round(ratio * 100)}%`;
    },
    done(text, { action: then } = {}) {
      if (text) node.querySelector('.toast-msg').textContent = text;
      node.querySelector('.progress')?.remove();
      addAction(then);
      arm(duration);
    },
  };
}

export function toastError(message) {
  return toast(message, { error: true, duration: 4500 });
}
