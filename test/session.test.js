import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseCookies, Session } from '../src/x/session.js';

test('cookie-editor JSON export, filtered to X domains', () => {
  const jar = parseCookies(JSON.stringify([
    { name: 'auth_token', value: 'abc', domain: '.x.com' },
    { name: 'ct0', value: 'def', domain: 'x.com' },
    { name: 'twid', value: 'u%3D42', domain: '.twitter.com' },
    { name: 'SID', value: 'nope', domain: '.google.com' },
  ]));
  assert.deepEqual(Object.fromEntries(jar), { auth_token: 'abc', ct0: 'def', twid: 'u%3D42' });
});

test('header strings and Netscape cookies.txt', () => {
  assert.equal(parseCookies('Cookie: auth_token=abc; ct0=def').get('ct0'), 'def');
  const txt = [
    '# Netscape HTTP Cookie File',
    '.x.com\tTRUE\t/\tTRUE\t1823591401\tauth_token\tabc',
    '#HttpOnly_.x.com\tTRUE\t/\tTRUE\t1823591401\tct0\tdef',
    '.example.com\tTRUE\t/\tFALSE\t0\tother\tzzz',
  ].join('\n');
  assert.deepEqual(Object.fromEntries(parseCookies(txt)), { auth_token: 'abc', ct0: 'def' });
});

test('session picks up rotated ct0 and persists it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snag-test-'));
  try {
    const s = new Session({ dataDir: dir, root: dir, env: { X_AUTH_TOKEN: 'abc', X_CT0: 'old' } });
    assert.equal(s.active, true);
    assert.equal(s.ct0, 'old');
    s.absorb(['ct0=new; Max-Age=21600; Path=/; Domain=.x.com; Secure', 'lang=en; Path=/']);
    assert.equal(s.ct0, 'new');
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'session.json'), 'utf8'));
    assert.equal(saved.cookies.ct0, 'new');
    assert.throws(() => s.replace('ct0=only'), /auth_token/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('userId comes from twid', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'snag-test-'));
  try {
    const s = new Session({ dataDir: dir, root: dir, env: { X_COOKIES: 'auth_token=a; twid=u%3D987654321012345678' } });
    assert.equal(s.userId, '987654321012345678');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
