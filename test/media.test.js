import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { MediaService } from '../src/media.js';

const VIDEO = 'https://video.twimg.com/amplify_video/1/vid/avc1/1280x590/abc.mp4?tag=21';
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

function reply(status, headers = {}, url = VIDEO) {
  const res = new Response(status === 204 || status === 304 ? null : 'x', { status, headers });
  Object.defineProperty(res, 'url', { value: url });
  return res;
}

function service(respond) {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return respond();
  };
  return { media: new MediaService({ userAgent: 'test', ffmpeg: 'snag-test-no-ffmpeg' }), calls };
}

test('size reads the total from a one-byte ranged request', async () => {
  const { media, calls } = service(() => reply(206, { 'content-type': 'video/mp4', 'content-range': 'bytes 0-0/5340238', 'content-length': '1' }));
  assert.deepEqual(await media.size(VIDEO), { bytes: 5340238 });
  assert.equal(calls[0].init.headers.range, 'bytes=0-0');
});

test('size never reports an error page as the file size', async () => {
  const { media } = service(() => reply(403, { 'content-type': 'text/html', 'content-length': '470' }));
  assert.deepEqual(await media.size(VIDEO), { bytes: null });
  const ok = service(() => reply(200, { 'content-type': 'text/html', 'content-length': '470' }));
  assert.deepEqual(await ok.media.size(VIDEO), { bytes: null });
});

test('size falls back to content-length when the range is ignored', async () => {
  const { media } = service(() => reply(200, { 'content-type': 'video/mp4', 'content-length': '19243397' }));
  assert.deepEqual(await media.size(VIDEO), { bytes: 19243397 });
});

test('size flags files the CDN no longer has', async () => {
  const { media } = service(() => reply(404, { 'content-length': '0' }));
  assert.deepEqual(await media.size(VIDEO), { bytes: null, missing: true });
});

test('size treats network failures and foreign redirects as unknown', async () => {
  const down = service(() => {
    throw new TypeError('fetch failed');
  });
  assert.deepEqual(await down.media.size(VIDEO), { bytes: null });
  const moved = service(() => reply(206, { 'content-type': 'video/mp4', 'content-range': 'bytes 0-0/99' }, 'https://example.com/x.mp4'));
  assert.deepEqual(await moved.media.size(VIDEO), { bytes: null });
});

test('size only accepts X media URLs', async () => {
  const { media, calls } = service(() => reply(206));
  await assert.rejects(media.size('https://example.com/a.mp4'), /Only media from X/);
  assert.equal(calls.length, 0);
});
