// Number and date formatting the way the X apps do it.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function trim1(n) {
  // 1.0K -> 1K, 12.34K -> 12.3K; never round 999.95K up into "1000K"
  const fixed = n >= 100 ? Math.floor(n).toString() : (Math.floor(n * 10) / 10).toString();
  return fixed;
}

export function compact(n) {
  if (n == null || Number.isNaN(n)) return '';
  const v = Math.abs(n);
  if (v < 10_000) return n.toLocaleString('en-US');
  if (v < 1_000_000) return `${trim1(n / 1000)}K`;
  if (v < 1_000_000_000) return `${trim1(n / 1_000_000)}M`;
  return `${trim1(n / 1_000_000_000)}B`;
}

export function full(n) {
  return n == null ? '' : n.toLocaleString('en-US');
}

export function relative(iso, now = Date.now()) {
  if (!iso) return '';
  const d = new Date(iso);
  const s = Math.max(0, Math.floor((now - d.getTime()) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return sameYear ? `${MONTHS[d.getMonth()]} ${d.getDate()}` : `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function clock(iso) {
  const d = new Date(iso);
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const ap = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${m} ${ap}`;
}

export function longDate(iso) {
  const d = new Date(iso);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function fullStamp(iso) {
  const d = new Date(iso);
  return d.toLocaleString('en-US', { dateStyle: 'full', timeStyle: 'short' });
}

export function joined(iso) {
  const d = new Date(iso);
  return `Joined ${MONTHS_LONG[d.getMonth()]} ${d.getFullYear()}`;
}

export function born({ day, month, year }) {
  if (!month) return year ? `Born ${year}` : '';
  const m = MONTHS_LONG[month - 1];
  if (day && year) return `Born ${m} ${day}, ${year}`;
  if (day) return `Born ${m} ${day}`;
  return `Born ${m}${year ? ` ${year}` : ''}`;
}

export function duration(ms) {
  if (ms == null || !Number.isFinite(ms)) return '';
  const total = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

export function bytes(n) {
  if (!n && n !== 0) return '';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

export function plural(n, one, many = `${one}s`) {
  return n === 1 ? one : many;
}

export function stamp(iso) {
  const d = iso ? new Date(iso) : new Date();
  const p = (x) => String(x).padStart(2, '0');
  return {
    date: `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`,
    time: `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`,
  };
}

export function label(m) {
  if (m.type === 'gif') return 'GIF';
  if (m.type === 'video') return 'Video';
  return 'Photo';
}

export function resolution(v) {
  if (!v?.width || !v?.height) return '';
  const short = Math.min(v.width, v.height);
  return `${short}p`;
}
