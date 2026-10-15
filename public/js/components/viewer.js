// Full-screen media viewer: swipe between items, pinch / double-tap zoom on
// photos, drag down to dismiss, and download / copy / share from the bar.

import { html, el, icon } from '../lib/dom.js';
import { pushOverlay, whenSettled } from './overlay.js';
import { avatar, nameBlock, sized } from './post.js';
import { createPlayer } from './player.js';
import { downloadMedia, copyImage, copyText, shareMedia, canShareFiles } from '../lib/download.js';
import { mediaMenu } from './menus.js';
import { navigate } from '../router.js';

const MAX_ZOOM = 5;

export function openViewer(post, index, { items } = {}) {
  // items: [{ post, index }] — lets the profile grid swipe across posts
  const list = items?.length ? items : post.media.map((_, i) => ({ post, index: i }));
  let current = Math.max(0, list.findIndex((it) => it.post.id === post.id && it.index === index));

  const root = el(html`<div class="viewer" role="dialog" aria-modal="true" aria-label="Media viewer">
    <div class="viewer-top">
      <button type="button" class="icon-btn glass-btn" data-v="close" aria-label="Close">${icon('close')}</button>
      <span class="grow"></span>
      <span class="viewer-count" aria-live="polite"></span>
      <span class="grow"></span>
      <button type="button" class="icon-btn glass-btn" data-v="more" aria-label="More options">${icon('more')}</button>
    </div>
    <div class="viewer-stage">
      <div class="viewer-track">${list.map(() => html`<div class="viewer-slide"></div>`)}</div>
      <button type="button" class="viewer-arrow prev icon-btn glass-btn" data-v="prev" aria-label="Previous">${icon('chevron-left')}</button>
      <button type="button" class="viewer-arrow next icon-btn glass-btn" data-v="next" aria-label="Next">${icon('chevron-right')}</button>
    </div>
    <div class="viewer-bottom">
      <div class="viewer-who"></div>
      <div class="viewer-caption"></div>
      <div class="viewer-actions">
        <button type="button" class="btn btn-primary" data-v="download">${icon('download')}<span>Download</span></button>
        <button type="button" class="icon-btn" data-v="copy" aria-label="Copy">${icon('copy')}</button>
        ${canShareFiles() ? html`<button type="button" class="icon-btn" data-v="share" aria-label="Share file">${icon('share')}</button>` : ''}
        <span class="grow"></span>
        <a class="icon-btn" data-v="open" target="_blank" rel="noopener noreferrer" aria-label="Open original">${icon('arrow-up-right')}</a>
      </div>
      ${list.length > 1 && list.length <= 20 ? html`<div class="viewer-dots">${list.map(() => html`<i></i>`)}</div>` : ''}
    </div>
  </div>`);

  const stage = root.querySelector('.viewer-stage');
  const track = root.querySelector('.viewer-track');
  const slides = [...track.children];
  const players = new Map();
  const zoom = new Map(); // slide index -> { s, x, y }
  document.getElementById('layer').append(root);

  // ---------------------------------------------------------- slides

  function fill(i) {
    const slide = slides[i];
    if (!slide || slide.dataset.ready) return;
    slide.dataset.ready = '1';
    const { post: p, index: mi } = list[i];
    const m = p.media[mi];
    if (m.type === 'photo') {
      slide.append(el(html`<img src="${sized(m.thumb, m.width > 1200 ? 'large' : 'medium')}" alt="${m.alt || ''}" draggable="false">`));
    } else {
      slide.append(el(html`<img src="${m.poster || m.preview}" alt="" draggable="false">`));
    }
  }

  function activate(i) {
    for (const [k, pl] of players) {
      if (k !== i) {
        pl.destroy();
        pl.el.remove();
        players.delete(k);
        const slide = slides[k];
        slide.querySelector('img')?.removeAttribute('hidden');
      }
    }
    const { post: p, index: mi } = list[i];
    const m = p.media[mi];
    if (m.type !== 'photo' && m.variants?.length && !players.has(i)) {
      const pl = createPlayer(m, { autoplay: true });
      slides[i].querySelector('img')?.setAttribute('hidden', '');
      slides[i].append(pl.el);
      players.set(i, pl);
    }
  }

  function chrome() {
    const { post: p, index: mi } = list[current];
    const m = p.media[mi];
    root.querySelector('.viewer-count').textContent = list.length > 1 ? `${current + 1} / ${list.length}` : '';
    root.querySelector('.viewer-who').innerHTML = html`${avatar(p.author, 'sm')}
      <div style="min-width:0;flex:1">
        <a href="/${p.author.screenName}" data-v="profile">${nameBlock(p.author)}</a>
        <div class="handle">@${p.author.screenName}</div>
      </div>
      <a class="btn btn-outline" style="color:#fff;border-color:rgba(255,255,255,.35)" href="/${p.author.screenName}/status/${p.id}" data-v="post">View post</a>`.toString();
    const caption = root.querySelector('.viewer-caption');
    caption.textContent = m.alt || p.text || '';
    caption.classList.toggle('alt', Boolean(m.alt));
    caption.hidden = !caption.textContent;
    const original = m.type === 'photo' ? m.url : m.variants?.[0]?.url || m.url;
    root.querySelector('[data-v="open"]').href = original || '#';
    root.querySelector('[data-v="download"] span').textContent = m.type === 'photo' ? 'Download' : m.type === 'gif' ? 'Download GIF' : 'Download video';
    root.querySelector('[data-v="copy"]').setAttribute('aria-label', m.type === 'photo' ? 'Copy image' : 'Copy video link');
    root.querySelectorAll('.viewer-dots i').forEach((d, k) => d.classList.toggle('on', k === current));
    root.querySelector('[data-v="prev"]').hidden = current === 0;
    root.querySelector('[data-v="next"]').hidden = current === list.length - 1;
  }

  function place(animate) {
    track.classList.toggle('animate', animate);
    track.style.transform = `translate3d(${-current * 100}%,0,0)`;
  }

  function go(i, animate = true) {
    if (i < 0 || i >= list.length) {
      place(true);
      return;
    }
    resetZoom(current);
    current = i;
    [i - 1, i, i + 1].forEach(fill);
    place(animate);
    chrome();
    activate(i);
  }

  // ---------------------------------------------------------- zoom

  function photoOf(i) {
    const m = list[i].post.media[list[i].index];
    return m.type === 'photo' ? slides[i].querySelector('img') : null;
  }

  function applyZoom(i) {
    const img = photoOf(i);
    const z = zoom.get(i);
    if (!img) return;
    img.style.transform = z && z.s > 1 ? `translate(${z.x}px, ${z.y}px) scale(${z.s})` : '';
  }

  function resetZoom(i, animate = false) {
    const img = photoOf(i);
    zoom.delete(i);
    if (!img) return;
    img.style.transition = animate ? 'transform .25s var(--ease-out)' : '';
    img.style.transform = '';
  }

  function baseRect(img) {
    const prev = img.style.transform;
    img.style.transform = '';
    const r = img.getBoundingClientRect();
    img.style.transform = prev;
    return r;
  }

  function clampZoom(i, z) {
    const img = photoOf(i);
    const b = baseRect(img);
    const s = stage.getBoundingClientRect();
    const w = b.width * z.s;
    const h = b.height * z.s;
    const fit = (size, view0, view1, base0, t) => {
      if (size <= view1 - view0) return (view0 + view1) / 2 - base0 - size / 2;
      return Math.min(view0 - base0, Math.max(view1 - base0 - size, t));
    };
    z.x = fit(w, s.left, s.right, b.left, z.x);
    z.y = fit(h, s.top, s.bottom, b.top, z.y);
    return z;
  }

  function zoomAt(i, scale, cx, cy, animate = false) {
    const img = photoOf(i);
    if (!img) return;
    const b = baseRect(img);
    const z = zoom.get(i) || { s: 1, x: 0, y: 0 };
    const ns = Math.min(MAX_ZOOM, Math.max(1, scale));
    const lx = (cx - b.left - z.x) / z.s;
    const ly = (cy - b.top - z.y) / z.s;
    const next = clampZoom(i, { s: ns, x: cx - b.left - lx * ns, y: cy - b.top - ly * ns });
    if (ns <= 1.01) return resetZoom(i, animate);
    zoom.set(i, next);
    img.style.transition = animate ? 'transform .25s var(--ease-out)' : '';
    applyZoom(i);
    // swap in the original file once someone actually zooms
    const m = list[i].post.media[list[i].index];
    if (!img.dataset.full && m.url) {
      img.dataset.full = '1';
      const full = new Image();
      full.onload = () => {
        img.src = m.url;
      };
      full.src = m.url;
    }
  }

  // ---------------------------------------------------------- gestures

  const pointers = new Map();
  let gesture = null;
  let lastTap = 0;
  const width = () => stage.clientWidth || 1;

  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.player-ui, .viewer-arrow')) return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const z = zoom.get(current);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      gesture = { type: 'pinch', dist: Math.hypot(a.x - b.x, a.y - b.y), s: z?.s || 1, moved: true };
      return;
    }
    gesture = { type: 'pending', x0: e.clientX, y0: e.clientY, t0: performance.now(), zoomed: z && z.s > 1, zx: z?.x || 0, zy: z?.y || 0, moved: false };
  });

  stage.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || !gesture) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture.type === 'pinch' && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      zoomAt(current, (gesture.s * dist) / gesture.dist, (a.x + b.x) / 2, (a.y + b.y) / 2);
      return;
    }
    const dx = e.clientX - gesture.x0;
    const dy = e.clientY - gesture.y0;
    if (gesture.type === 'pending') {
      if (Math.hypot(dx, dy) < 8) return;
      gesture.moved = true;
      if (gesture.zoomed) gesture.type = 'pan';
      else gesture.type = Math.abs(dx) > Math.abs(dy) ? 'swipe' : dy > 0 ? 'dismiss' : 'none';
    }
    if (gesture.type === 'pan') {
      const z = zoom.get(current);
      if (!z) return;
      z.x = gesture.zx + dx;
      z.y = gesture.zy + dy;
      clampZoom(current, z);
      applyZoom(current);
    } else if (gesture.type === 'swipe') {
      const edge = (current === 0 && dx > 0) || (current === list.length - 1 && dx < 0) ? 0.35 : 1;
      track.classList.remove('animate');
      track.style.transform = `translate3d(calc(${-current * 100}% + ${dx * edge}px),0,0)`;
    } else if (gesture.type === 'dismiss') {
      const slide = slides[current];
      slide.style.transform = `translate3d(0, ${dy}px, 0) scale(${1 - Math.min(dy / 1600, 0.12)})`;
      root.style.backgroundColor = `rgba(0,0,0,${1 - Math.min(dy / 400, 0.8)})`;
    }
  });

  const finish = (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (!gesture) return;
    if (gesture.type === 'pinch') {
      if (pointers.size === 0) gesture = null;
      else {
        const [p] = [...pointers.values()];
        const z = zoom.get(current);
        gesture = { type: z ? 'pan' : 'none', x0: p.x, y0: p.y, zx: z?.x || 0, zy: z?.y || 0, moved: true };
      }
      return;
    }
    const dx = e.clientX - gesture.x0;
    const dy = e.clientY - gesture.y0;
    const dt = Math.max(1, performance.now() - (gesture.t0 || 0));
    if (gesture.type === 'swipe') {
      const fast = Math.abs(dx) / dt > 0.45;
      if (dx < 0 && (fast || -dx > width() * 0.2)) go(current + 1);
      else if (dx > 0 && (fast || dx > width() * 0.2)) go(current - 1);
      else place(true);
    } else if (gesture.type === 'dismiss') {
      const slide = slides[current];
      if (dy > 120 || dy / dt > 0.6) {
        close();
      } else {
        slide.style.transition = 'transform .25s var(--ease-out)';
        slide.style.transform = '';
        root.style.backgroundColor = '';
        setTimeout(() => (slide.style.transition = ''), 260);
      }
    } else if (!gesture.moved && e.type === 'pointerup') {
      onTap(e);
    }
    gesture = null;
  };
  stage.addEventListener('pointerup', finish);
  stage.addEventListener('pointercancel', finish);

  function onTap(e) {
    if (e.target.closest('video, .player')) return;
    const now = performance.now();
    if (now - lastTap < 300 && photoOf(current)) {
      lastTap = 0;
      const z = zoom.get(current);
      if (z && z.s > 1) resetZoom(current, true);
      else zoomAt(current, 2.5, e.clientX, e.clientY, true);
      return;
    }
    lastTap = now;
    setTimeout(() => {
      if (lastTap === now) root.classList.toggle('chrome-hidden');
    }, 280);
  }

  stage.addEventListener(
    'wheel',
    (e) => {
      if (!photoOf(current)) return;
      e.preventDefault();
      const z = zoom.get(current);
      zoomAt(current, (z?.s || 1) * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX, e.clientY);
    },
    { passive: false },
  );

  // ---------------------------------------------------------- actions

  const act = (name) => {
    const { post: p, index: mi } = list[current];
    const m = p.media[mi];
    switch (name) {
      case 'close':
        return close();
      case 'prev':
        return go(current - 1);
      case 'next':
        return go(current + 1);
      case 'download':
        return downloadMedia(p, mi);
      case 'copy':
        return m.type === 'photo' ? copyImage(m.url) : copyText(m.variants?.[0]?.url || m.url, 'Video link copied');
      case 'share':
        return shareMedia(p, mi);
      case 'more':
        return mediaMenu(p, mi, { inViewer: true });
      default:
    }
  };
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-v]');
    if (!t) return;
    const v = t.dataset.v;
    if (v === 'open') return;
    if (v === 'post' || v === 'profile') {
      e.preventDefault();
      const href = t.getAttribute('href');
      close();
      whenSettled().then(() => navigate(href));
      return;
    }
    e.preventDefault();
    act(v);
  });

  const onKey = (e) => {
    if (e.key === 'ArrowRight') go(current + 1);
    else if (e.key === 'ArrowLeft') go(current - 1);
    else if (e.key === 'd' && !e.metaKey && !e.ctrlKey) act('download');
  };
  document.addEventListener('keydown', onKey);
  const onResize = () => {
    resetZoom(current);
    place(false);
  };
  window.addEventListener('resize', onResize);

  // ---------------------------------------------------------- lifecycle

  let closed = false;
  function teardown() {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    for (const pl of players.values()) pl.destroy();
    root.classList.add('closing');
    root.addEventListener('animationend', () => root.remove(), { once: true });
    setTimeout(() => root.remove(), 250);
  }
  const release = pushOverlay(teardown);
  function close() {
    release();
    teardown();
  }

  go(current, false);
  root.querySelector('[data-v="close"]').focus({ preventScroll: true });
  return close;
}
