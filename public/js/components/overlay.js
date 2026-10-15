// Sheets, dialogs and the media viewer register here so the browser's Back
// button (and Esc) close the top-most overlay instead of leaving the page.

import { lockScroll } from '../lib/dom.js';

const stack = [];
let pendingBacks = 0;
let settleWaiters = [];

function settle() {
  if (pendingBacks > 0) return;
  const waiters = settleWaiters;
  settleWaiters = [];
  waiters.forEach((fn) => fn());
}

export function pushOverlay(close) {
  const entry = { close, closed: false };
  stack.push(entry);
  history.pushState({ ...(history.state || {}), overlay: stack.length }, '');
  lockScroll(true);
  return () => {
    // closed from inside (button, swipe): drop the history entry we added
    if (entry.closed) return;
    entry.closed = true;
    const i = stack.indexOf(entry);
    if (i >= 0) stack.splice(i, 1);
    if (!stack.length) lockScroll(false);
    pendingBacks++;
    history.back();
  };
}

// Resolves once every history.back() we issued has been consumed, so a
// follow-up navigation can't be undone by a late popstate.
export function whenSettled() {
  return new Promise((resolve) => {
    settleWaiters.push(resolve);
    settle();
  });
}

// Router calls this first on popstate; true means "handled, don't navigate".
export function handlePopForOverlay() {
  if (pendingBacks > 0) {
    pendingBacks--;
    settle();
    return true;
  }
  const top = stack.pop();
  if (!top) return false;
  top.closed = true;
  if (!stack.length) lockScroll(false);
  top.close();
  return true;
}

export function overlayOpen() {
  return stack.length > 0;
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && stack.length) {
    e.preventDefault();
    history.back();
  }
});
