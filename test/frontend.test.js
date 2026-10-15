// The front end's pure helpers are plain ES modules, so they run in Node too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compact, duration, bytes, relative, born, resolution } from '../public/js/lib/format.js';
import { richText, bioText, plainText } from '../public/js/lib/text.js';
import { html, raw } from '../public/js/lib/dom.js';

test('counts read like the X apps', () => {
  assert.equal(compact(999), '999');
  assert.equal(compact(1204), '1,204');
  assert.equal(compact(12_345), '12.3K');
  assert.equal(compact(999_999), '999K');
  assert.equal(compact(1_431_212), '1.4M');
  assert.equal(compact(92_321_738), '92.3M');
});

test('durations, sizes and dates', () => {
  assert.equal(duration(8475), '0:08');
  assert.equal(duration(3_725_000), '1:02:05');
  assert.equal(bytes(2_451_219), '2.3 MB');
  assert.equal(bytes(900), '900 B');
  assert.equal(born({ day: 1, month: 10, year: 1958 }), 'Born October 1, 1958');
  assert.equal(resolution({ width: 1920, height: 1080 }), '1080p');
  const now = Date.parse('2026-10-15T12:00:00Z');
  assert.equal(relative('2026-10-15T11:59:30Z', now), '30s');
  assert.equal(relative('2026-10-15T09:00:00Z', now), '3h');
});

test('templates escape by default', () => {
  const evil = '<img src=x onerror=alert(1)>';
  assert.equal(String(html`<p>${evil}</p>`), '<p>&lt;img src=x onerror=alert(1)&gt;</p>');
  assert.equal(String(html`<p>${raw('<b>ok</b>')}</p>`), '<p><b>ok</b></p>');
});

test('rich text links entities and escapes the rest', () => {
  const text = 'Hi @NASA <3 see https://t.co/abc #space';
  const at = (s) => Array.from(text.slice(0, text.indexOf(s))).length;
  const out = String(richText(text, [
    { type: 'mention', start: at('@NASA'), end: at('@NASA') + 5, screenName: 'NASA' },
    { type: 'url', start: at('https'), end: at('https') + 16, url: 'https://x.com/SpaceX/status/123', display: 'x.com/SpaceX/status/1…' },
    { type: 'hashtag', start: at('#space'), end: at('#space') + 6, tag: 'space' },
  ]));
  assert.match(out, /<a href="\/NASA">@NASA<\/a>/);
  assert.match(out, /&lt;3/);
  assert.match(out, /<a href="\/SpaceX\/status\/123">x\.com\/SpaceX\/status\/1…<\/a>/);
  assert.match(out, /href="https:\/\/x\.com\/hashtag\/space" target="_blank"/);
});

test('bios auto-link mentions and hashtags', () => {
  const out = String(bioText('Built by @SpaceX engineers #Mars'));
  assert.match(out, /<a href="\/SpaceX">@SpaceX<\/a>/);
  assert.match(out, /hashtag\/Mars/);
});

test('copied text expands t.co links', () => {
  assert.equal(plainText('read https://t.co/abc now', [{ type: 'url', start: 5, end: 21, url: 'https://go.nasa.gov/x' }]), 'read https://go.nasa.gov/x now');
});
