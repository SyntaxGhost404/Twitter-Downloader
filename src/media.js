// Media proxy (so downloads get a real filename and clipboard copies stay
// same-origin), ZIP bundles and optional MP4 -> GIF conversion via ffmpeg.

import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { ZipWriter } from './lib/zip-writer.js';

const ALLOWED_HOSTS = new Set(['pbs.twimg.com', 'video.twimg.com', 'abs.twimg.com']);
const ZIP_TTL = 30 * 60_000;
const MAX_ZIP_FILES = 400;
const GIF_SOURCE_LIMIT = 60 * 1024 * 1024;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function checkMediaUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new HttpError(400, 'Not a valid media URL.');
  }
  if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname)) {
    throw new HttpError(400, 'Only media from X’s CDN can be fetched.');
  }
  return url;
}

const isMedia = (type) => /^(video|image)\/|^(application|binary)\/octet-stream/i.test(type || '');

export function safeFilename(name, fallback = 'download') {
  const cleaned = String(name || '')
    .normalize('NFC')
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 180);
  return cleaned || fallback;
}

export function contentDisposition(name, type = 'attachment') {
  const safe = safeFilename(name);
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(safe)}`;
}

export class MediaService {
  constructor({ userAgent, ffmpeg, log = () => {} }) {
    this.userAgent = userAgent;
    this.ffmpegPath = ffmpeg;
    this.log = log;
    this.zipJobs = new Map();
    this.gifSlots = 2;
    this.ffmpeg = this.#probeFfmpeg();
    setInterval(() => this.#sweep(), 5 * 60_000).unref();
  }

  #probeFfmpeg() {
    try {
      const r = spawnSync(this.ffmpegPath, ['-hide_banner', '-version'], { timeout: 5000 });
      return r.status === 0;
    } catch {
      return false;
    }
  }

  #sweep() {
    const now = Date.now();
    for (const [token, job] of this.zipJobs) if (now - job.created > ZIP_TTL) this.zipJobs.delete(token);
  }

  #upstream(url, { range, signal } = {}) {
    const headers = { 'user-agent': this.userAgent, accept: '*/*' };
    if (range) headers.range = range;
    return fetch(url, { headers, signal, redirect: 'follow' });
  }

  async proxy(req, res, rawUrl, filename) {
    const url = checkMediaUrl(rawUrl);
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    let upstream;
    try {
      upstream = await this.#upstream(url, { range: req.headers.range, signal: controller.signal });
    } catch (err) {
      if (controller.signal.aborted) return;
      throw new HttpError(502, 'Could not reach X’s media servers.');
    }
    if (!ALLOWED_HOSTS.has(new URL(upstream.url).hostname)) throw new HttpError(502, 'Unexpected redirect.');
    if (upstream.status >= 400) {
      throw new HttpError(upstream.status === 404 ? 404 : 502, upstream.status === 404 ? 'That file is gone.' : `Media server answered ${upstream.status}.`);
    }

    const headers = {
      'content-type': upstream.headers.get('content-type') || 'application/octet-stream',
      'cache-control': 'public, max-age=86400',
      'accept-ranges': 'bytes',
    };
    for (const h of ['content-length', 'content-range', 'last-modified', 'etag']) {
      const v = upstream.headers.get(h);
      if (v) headers[h] = v;
    }
    if (filename) headers['content-disposition'] = contentDisposition(filename);
    res.writeHead(upstream.status, headers);
    if (req.method === 'HEAD' || !upstream.body) return res.end();
    try {
      await pipeline(Readable.fromWeb(upstream.body), res);
    } catch {
      // client went away mid-transfer; nothing to clean up
    }
  }

  // Byte size of a file without downloading it (quality picker, download
  // toasts). A one-byte ranged GET gets the real total from Content-Range;
  // error pages and other non-media answers count as unknown rather than as
  // a tiny file, and a file the CDN no longer has is reported as missing.
  async size(rawUrl) {
    const url = checkMediaUrl(rawUrl);
    let res;
    try {
      res = await this.#upstream(url, { range: 'bytes=0-0' });
    } catch {
      return { bytes: null };
    }
    res.body?.cancel().catch(() => {});
    if (res.status === 404 || res.status === 410) return { bytes: null, missing: true };
    if (!ALLOWED_HOSTS.has(new URL(res.url).hostname) || !isMedia(res.headers.get('content-type'))) return { bytes: null };
    if (res.status === 206) {
      const total = Number(/\/(\d+)\s*$/.exec(res.headers.get('content-range') || '')?.[1]);
      return { bytes: total > 0 ? total : null };
    }
    if (res.status === 200) return { bytes: Number(res.headers.get('content-length')) || null };
    return { bytes: null };
  }

  createZip({ name, files }) {
    if (!Array.isArray(files) || !files.length) throw new HttpError(400, 'Nothing to put in the archive.');
    if (files.length > MAX_ZIP_FILES) throw new HttpError(400, `At most ${MAX_ZIP_FILES} files per archive.`);
    const clean = files.map((f, i) => {
      checkMediaUrl(f.url);
      return { url: f.url, name: safeFilename(f.name, `file-${i + 1}`), date: f.date ? new Date(f.date) : null };
    });
    const token = randomBytes(12).toString('base64url');
    this.zipJobs.set(token, { name: safeFilename(name, 'media'), files: clean, created: Date.now() });
    return token;
  }

  async streamZip(req, res, token) {
    const job = this.zipJobs.get(token);
    if (!job) throw new HttpError(404, 'This download link expired. Start it again from the page.');
    const controller = new AbortController();
    res.on('close', () => controller.abort());

    res.writeHead(200, {
      'content-type': 'application/zip',
      'content-disposition': contentDisposition(`${job.name}.zip`),
      'cache-control': 'no-store',
    });
    const write = (buf) =>
      new Promise((resolve, reject) => {
        if (controller.signal.aborted) return reject(new Error('aborted'));
        if (res.write(buf)) resolve();
        else res.once('drain', resolve);
      });
    const zip = new ZipWriter(write);
    const failed = [];
    try {
      for (const file of job.files) {
        let upstream;
        try {
          upstream = await this.#upstream(file.url, { signal: controller.signal });
          if (!upstream.ok || !upstream.body) throw new Error(`HTTP ${upstream.status}`);
        } catch (err) {
          if (controller.signal.aborted) throw err;
          failed.push(`${file.name}: ${err.message}`);
          continue;
        }
        await zip.addEntry(file.name, Readable.fromWeb(upstream.body), file.date);
      }
      if (failed.length) {
        const note = `These files could not be fetched when the archive was built:\n\n${failed.join('\n')}\n`;
        await zip.addEntry('MISSING.txt', [Buffer.from(note)], new Date());
      }
      await zip.finish();
      res.end();
    } catch (err) {
      if (!controller.signal.aborted) this.log(`zip ${token}: ${err.message}`);
      res.destroy();
    }
  }

  async gif(req, res, rawUrl, filename) {
    if (!this.ffmpeg) throw new HttpError(501, 'GIF conversion needs ffmpeg on the server.');
    const url = checkMediaUrl(rawUrl);
    if (this.gifSlots <= 0) throw new HttpError(503, 'Already converting a couple of GIFs. Try again in a moment.');
    this.gifSlots--;
    const tmp = path.join(os.tmpdir(), `snag-${randomBytes(6).toString('hex')}.mp4`);
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    try {
      const upstream = await this.#upstream(url, { signal: controller.signal });
      if (!upstream.ok) throw new HttpError(502, `Media server answered ${upstream.status}.`);
      const len = Number(upstream.headers.get('content-length'));
      if (len > GIF_SOURCE_LIMIT) throw new HttpError(413, 'That clip is too long to turn into a GIF.');
      await pipeline(Readable.fromWeb(upstream.body), fs.createWriteStream(tmp));

      const filter =
        'fps=15,scale=\'min(540,iw)\':-2:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4';
      const ff = spawn(this.ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-i', tmp, '-vf', filter, '-loop', '0', '-f', 'gif', 'pipe:1']);
      controller.signal.addEventListener('abort', () => ff.kill('SIGKILL'));
      let stderr = '';
      ff.stderr.on('data', (d) => (stderr += d));
      let started = false;
      ff.stdout.once('data', () => {
        started = true;
        res.writeHead(200, {
          'content-type': 'image/gif',
          'content-disposition': contentDisposition(filename || 'animation.gif'),
          'cache-control': 'no-store',
        });
      });
      ff.stdout.on('data', (d) => res.write(d));
      const code = await new Promise((resolve) => ff.on('close', resolve));
      if (!started) throw new HttpError(500, `Conversion failed${stderr ? `: ${stderr.trim().split('\n').pop()}` : '.'}`);
      if (code !== 0) this.log(`ffmpeg exited with ${code}: ${stderr.trim()}`);
      res.end();
    } finally {
      this.gifSlots++;
      fs.rm(tmp, { force: true }, () => {});
    }
  }
}
