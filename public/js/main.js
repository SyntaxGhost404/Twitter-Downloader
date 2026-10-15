import { route, start } from './router.js';
import { applyAppearance, settings } from './lib/store.js';
import { loadFeatures } from './components/menus.js';

applyAppearance();
settings.subscribe(applyAppearance);

const view = (name) => () => import(`./views/${name}.js`);

route('/', view('home'));
route('/search', view('search'));
route('/downloads', view('downloads'));
route('/settings/:page?', view('settings'));
route('/share', view('share'));
route('/batch', view('batch'));
route('/i/status/:id', view('post'));
route('/i/web/status/:id', view('post'));
route('/i/user/:userId', view('profile'));
route('/:user/status/:id', view('post'));
route('/:user/status/:id/:kind/:n', view('post'));
route('/:user/:tab?', view('profile'));

const tabbar = document.querySelector('.tabbar');
const TAB_FOR = { '/': 'home', '/search': 'search', '/downloads': 'downloads', '/settings': 'settings' };

function updateTabs(url) {
  const path = url.pathname.startsWith('/settings') ? '/settings' : url.pathname;
  const active = TAB_FOR[path];
  for (const a of tabbar.querySelectorAll('.tabbar-item')) {
    if (a.dataset.tab === active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  if (active === 'downloads') tabbar.querySelector('.tabbar-dot').hidden = true;
  tabbar.classList.remove('away');
  const titles = { home: 'Snag', search: 'Search · Snag', downloads: 'Downloads · Snag', settings: 'Settings · Snag' };
  if (titles[active]) document.title = titles[active];
}

start(document.getElementById('view'), {
  notFound: view('notfound'),
  change: updateTabs,
});

// The bottom bar slides away while scrolling down, back on scroll up.
let lastY = window.scrollY;
let ticking = false;
window.addEventListener(
  'scroll',
  () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      const y = window.scrollY;
      if (Math.abs(y - lastY) > 6) {
        tabbar.classList.toggle('away', y > lastY && y > 120);
        lastY = y;
      }
      ticking = false;
    });
  },
  { passive: true },
);

// "/" focuses the main input wherever there is one
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || document.activeElement?.isContentEditable) return;
  const input = document.querySelector('.page [data-primary-input]');
  if (input) {
    e.preventDefault();
    input.focus();
  }
});

loadFeatures();

const secure = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
if ('serviceWorker' in navigator && secure) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
