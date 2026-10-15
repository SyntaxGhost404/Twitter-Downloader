// Understands whatever people paste: post and profile links from x.com,
// twitter.com and the usual mirrors/embed fixers, @handles, bare ids,
// and t.co / pic.x.com short links (which need a network hop).

const MIRRORS = new Set([
  'x.com', 'twitter.com', 'fxtwitter.com', 'fixupx.com', 'vxtwitter.com', 'fixvx.com', 'twittpr.com',
  'xcancel.com', 'girlcockx.com', 'stupidpenisx.com', 'nitter.net',
]);
const isMirror = (host) =>
  MIRRORS.has(host) || host.startsWith('nitter.') || /\.(fxtwitter|fixupx|vxtwitter|fixvx)\.com$/.test(host);
const SHORT_HOSTS = /^(t\.co|pic\.(x|twitter)\.com)$/i;

const RESERVED = new Set([
  'home', 'explore', 'search', 'notifications', 'messages', 'i', 'settings', 'compose', 'login', 'logout',
  'signup', 'tos', 'privacy', 'about', 'jobs', 'hashtag', 'intent', 'share', 'account', 'downloads',
]);

const TABS = {
  media: 'media',
  photos: 'photos',
  videos: 'videos',
  with_replies: 'replies',
  replies: 'replies',
  highlights: 'highlights',
  likes: 'likes',
  reposts: 'reposts',
  articles: 'posts',
  superfollows: 'posts',
};

export const HANDLE_RE = /^[A-Za-z0-9_]{1,15}$/;

export function parseInput(input) {
  let text = String(input ?? '').trim();
  if (!text) return { type: 'empty' };

  // Shared text often wraps the link in prose ("Look at this https://x.com/...")
  const embedded = /https?:\/\/[^\s<>"']+/i.exec(text);
  if (embedded && embedded[0] !== text) text = embedded[0];
  text = text.replace(/[).,!?]+$/, '');

  if (/^\d{5,25}$/.test(text)) return { type: 'post', id: text };
  if (/^@?[A-Za-z0-9_]{1,15}$/.test(text)) return { type: 'user', screenName: text.replace(/^@/, ''), tab: null };

  let url;
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return { type: 'unknown' };
  }

  const host = url.hostname.toLowerCase().replace(/^(www|mobile|m)\./, '');
  if (SHORT_HOSTS.test(host)) return { type: 'short', url: url.toString() };

  const parts = url.pathname.split('/').filter(Boolean).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      return p;
    }
  });

  // /user/status/123[/photo/2|/video/1], /i/status/123, /i/web/status/123.
  // Any host is fine here: embed fixers and front ends all keep the id.
  const statusAt = parts.findIndex((p) => p === 'status' || p === 'statuses');
  if (statusAt >= 0 && /^\d+$/.test(parts[statusAt + 1] || '')) {
    const id = parts[statusAt + 1];
    const owner = statusAt > 0 && HANDLE_RE.test(parts[statusAt - 1]) && parts[statusAt - 1] !== 'i' && parts[statusAt - 1] !== 'web'
      ? parts[statusAt - 1]
      : null;
    const kind = parts[statusAt + 2];
    const index = /^(photo|video)$/.test(kind || '') ? Math.max(1, Number(parts[statusAt + 3]) || 1) : null;
    return { type: 'post', id, screenName: owner, mediaIndex: index };
  }

  if (!isMirror(host)) return { type: 'unknown' };

  // /i/user/12345
  if (parts[0] === 'i' && parts[1] === 'user' && /^\d+$/.test(parts[2] || '')) {
    return { type: 'user', userId: parts[2], tab: null };
  }
  // /intent/user?screen_name=… or ?user_id=…
  if (parts[0] === 'intent' && (url.searchParams.get('screen_name') || url.searchParams.get('user_id'))) {
    const sn = url.searchParams.get('screen_name');
    return sn ? { type: 'user', screenName: sn, tab: null } : { type: 'user', userId: url.searchParams.get('user_id'), tab: null };
  }

  if (parts.length && HANDLE_RE.test(parts[0]) && !RESERVED.has(parts[0].toLowerCase())) {
    return { type: 'user', screenName: parts[0], tab: TABS[parts[1]?.toLowerCase()] || null };
  }
  return { type: 'unknown' };
}
