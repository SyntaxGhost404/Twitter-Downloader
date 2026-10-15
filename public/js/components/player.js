// Lightweight video player with X-style controls. GIFs (which X stores as
// MP4) loop silently without controls.

import { html, el, icon } from '../lib/dom.js';
import { duration } from '../lib/format.js';

const RATES = [1, 1.25, 1.5, 2, 0.5];
let preferMuted = false;

export function playbackVariant(media, maxHeight = 1080) {
  const list = media.variants || [];
  return list.find((v) => !v.height || Math.min(v.width || v.height, v.height) <= maxHeight) || list[list.length - 1] || null;
}

export function createPlayer(media, { autoplay = true, variant } = {}) {
  const gif = media.type === 'gif';
  const v = variant || playbackVariant(media);
  const root = el(html`<div class="player ${gif ? 'is-gif' : ''}">
    <video playsinline preload="metadata" poster="${media.poster || media.preview || ''}" ${gif ? html`loop muted` : ''}></video>
    ${gif
      ? ''
      : html`<div class="player-ui">
          <div class="player-bar" role="slider" aria-label="Seek" aria-valuemin="0" aria-valuemax="100" tabindex="0">
            <div class="player-track"><div class="player-buffer"></div><div class="player-fill"></div></div>
            <div class="player-knob"></div>
          </div>
          <div class="player-row">
            <button type="button" class="icon-btn" data-p="toggle" aria-label="Play">${icon('play')}</button>
            <span class="player-time">0:00 / ${duration(media.duration)}</span>
            <span class="grow"></span>
            <button type="button" class="player-rate" data-p="rate" aria-label="Playback speed">1×</button>
            <button type="button" class="icon-btn" data-p="mute" aria-label="Mute">${icon('sound')}</button>
            <button type="button" class="icon-btn" data-p="fs" aria-label="Full screen">${icon('expand')}</button>
          </div>
        </div>`}
  </div>`);

  const video = root.querySelector('video');
  if (v) video.src = v.url;
  video.muted = gif || preferMuted;

  // Some Chromium builds ship without H.264; say so instead of a dead frame.
  video.addEventListener('error', () => {
    if (root.querySelector('.player-error')) return;
    root.append(el(html`<div class="player-error">
      <p>This browser can’t play this ${gif ? 'GIF' : 'video'} here.</p>
      <p class="muted">Downloading still works, and the file plays in any video app.</p>
    </div>`));
  });

  if (gif) {
    if (autoplay) video.play().catch(() => {});
    return { el: root, video, destroy: () => video.removeAttribute('src') };
  }

  const fill = root.querySelector('.player-fill');
  const buffer = root.querySelector('.player-buffer');
  const knob = root.querySelector('.player-knob');
  const bar = root.querySelector('.player-bar');
  const time = root.querySelector('.player-time');
  const toggleBtn = root.querySelector('[data-p="toggle"]');
  const muteBtn = root.querySelector('[data-p="mute"]');
  const rateBtn = root.querySelector('[data-p="rate"]');
  const fsBtn = root.querySelector('[data-p="fs"]');

  const setIcon = (btn, name) => btn.querySelector('use').setAttribute('href', `/icons.svg#${name}`);
  const paint = () => {
    const d = video.duration || media.duration / 1000 || 0;
    const p = d ? video.currentTime / d : 0;
    fill.style.width = `${p * 100}%`;
    knob.style.left = `${p * 100}%`;
    bar.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    time.textContent = `${duration(video.currentTime * 1000)} / ${duration(d * 1000)}`;
  };
  const paintBuffer = () => {
    const d = video.duration;
    if (!d || !video.buffered.length) return;
    buffer.style.width = `${(video.buffered.end(video.buffered.length - 1) / d) * 100}%`;
  };
  const syncState = () => {
    setIcon(toggleBtn, video.paused ? 'play' : 'pause');
    toggleBtn.setAttribute('aria-label', video.paused ? 'Play' : 'Pause');
    setIcon(muteBtn, video.muted ? 'sound-off' : 'sound');
    muteBtn.setAttribute('aria-label', video.muted ? 'Unmute' : 'Mute');
  };

  video.addEventListener('timeupdate', paint);
  video.addEventListener('loadedmetadata', paint);
  video.addEventListener('progress', paintBuffer);
  video.addEventListener('play', syncState);
  video.addEventListener('pause', syncState);
  video.addEventListener('volumechange', syncState);
  video.addEventListener('ended', () => {
    video.currentTime = 0;
    syncState();
  });

  const toggle = () => (video.paused ? video.play().catch(() => {}) : video.pause());
  video.addEventListener('click', toggle);
  toggleBtn.addEventListener('click', toggle);
  muteBtn.addEventListener('click', () => {
    video.muted = !video.muted;
    preferMuted = video.muted;
  });
  rateBtn.addEventListener('click', () => {
    const next = RATES[(RATES.indexOf(video.playbackRate) + 1) % RATES.length];
    video.playbackRate = next;
    rateBtn.textContent = `${next}×`;
  });
  fsBtn.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen();
    else if (root.requestFullscreen) root.requestFullscreen().catch(() => video.webkitEnterFullscreen?.());
    else video.webkitEnterFullscreen?.();
  });
  document.addEventListener('fullscreenchange', () => setIcon(fsBtn, document.fullscreenElement ? 'collapse' : 'expand'));

  // scrubbing
  const seekTo = (clientX) => {
    const r = bar.getBoundingClientRect();
    const p = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    if (video.duration) video.currentTime = p * video.duration;
    paint();
  };
  bar.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    bar.setPointerCapture(e.pointerId);
    root.classList.add('scrubbing');
    seekTo(e.clientX);
  });
  bar.addEventListener('pointermove', (e) => {
    if (root.classList.contains('scrubbing')) seekTo(e.clientX);
  });
  const endScrub = () => root.classList.remove('scrubbing');
  bar.addEventListener('pointerup', endScrub);
  bar.addEventListener('pointercancel', endScrub);
  bar.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') video.currentTime = Math.min(video.duration || 0, video.currentTime + 5);
    if (e.key === 'ArrowLeft') video.currentTime = Math.max(0, video.currentTime - 5);
  });
  root.querySelector('.player-ui').addEventListener('pointerdown', (e) => e.stopPropagation());

  // hide controls while playing and idle
  let idleTimer = null;
  const wake = () => {
    root.classList.remove('idle');
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      if (!video.paused && !root.classList.contains('scrubbing')) root.classList.add('idle');
    }, 2600);
  };
  root.addEventListener('pointermove', wake);
  root.addEventListener('pointerdown', wake);
  video.addEventListener('play', wake);
  video.addEventListener('pause', () => root.classList.remove('idle'));

  syncState();
  if (autoplay) {
    video.play().catch(() => {
      // autoplay with sound blocked: start muted instead
      video.muted = true;
      video.play().catch(() => {});
    });
  }

  return {
    el: root,
    video,
    pause: () => video.pause(),
    play: () => video.play().catch(() => {}),
    destroy() {
      clearTimeout(idleTimer);
      video.pause();
      video.removeAttribute('src');
      video.load();
    },
  };
}

// Plays inline GIFs only while they are on screen.
let gifObserver = null;
export function watchGifs(root) {
  if (!('IntersectionObserver' in window)) return;
  gifObserver ??= new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) {
          if (!target.src && target.dataset.src) target.src = target.dataset.src;
          target.play().catch(() => {});
        } else if (!target.paused) {
          target.pause();
        }
      }
    },
    { rootMargin: '120px 0px', threshold: 0.25 },
  );
  root.querySelectorAll('video.gif:not([data-watched])').forEach((v) => {
    v.dataset.watched = '1';
    gifObserver.observe(v);
  });
}
