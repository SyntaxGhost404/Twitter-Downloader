import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseInput } from '../src/x/links.js';

test('post links from x.com, twitter.com and mirrors', () => {
  for (const url of [
    'https://x.com/NASA/status/2108285056170996122',
    'https://twitter.com/NASA/status/2108285056170996122?s=20&t=abc',
    'https://mobile.twitter.com/NASA/status/2108285056170996122',
    'https://fxtwitter.com/NASA/status/2108285056170996122',
    'https://vxtwitter.com/NASA/status/2108285056170996122/',
    'x.com/NASA/status/2108285056170996122',
  ]) {
    const r = parseInput(url);
    assert.equal(r.type, 'post', url);
    assert.equal(r.id, '2108285056170996122', url);
    assert.equal(r.screenName, 'NASA', url);
  }
});

test('media index and /i/ links', () => {
  assert.deepEqual(parseInput('https://x.com/NASA/status/123456789/photo/3'), {
    type: 'post',
    id: '123456789',
    screenName: 'NASA',
    mediaIndex: 3,
  });
  const i = parseInput('https://x.com/i/web/status/123456789');
  assert.equal(i.type, 'post');
  assert.equal(i.screenName, null);
});

test('links inside shared text', () => {
  const r = parseInput('look at this https://x.com/NASA/status/2108285056170996122?s=20 wow');
  assert.equal(r.id, '2108285056170996122');
});

test('profiles, handles and tabs', () => {
  assert.deepEqual(parseInput('@NASA'), { type: 'user', screenName: 'NASA', tab: null });
  assert.deepEqual(parseInput('https://x.com/SpaceX/media'), { type: 'user', screenName: 'SpaceX', tab: 'media' });
  assert.deepEqual(parseInput('https://twitter.com/SpaceX/with_replies'), { type: 'user', screenName: 'SpaceX', tab: 'replies' });
  assert.deepEqual(parseInput('https://x.com/i/user/11348282'), { type: 'user', userId: '11348282', tab: null });
});

test('ids, short links and junk', () => {
  assert.deepEqual(parseInput('2108285056170996122'), { type: 'post', id: '2108285056170996122' });
  assert.equal(parseInput('https://t.co/abc123').type, 'short');
  assert.equal(parseInput('https://pic.x.com/abc123').type, 'short');
  assert.equal(parseInput('https://example.com/foo').type, 'unknown');
  assert.equal(parseInput('https://x.com/home').type, 'unknown');
  assert.equal(parseInput('').type, 'empty');
});
