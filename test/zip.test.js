import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ZipWriter, crc32 } from '../src/lib/zip-writer.js';
import { ZipArchive } from '../src/apk/zip.js';

test('crc32 matches the reference value', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('streamed archive reads back byte for byte', async () => {
  const chunks = [];
  const zip = new ZipWriter(async (b) => chunks.push(Buffer.from(b)));
  const big = Buffer.alloc(300_000, 7);
  async function* parts() {
    yield big.subarray(0, 100_000);
    yield big.subarray(100_000);
  }
  await zip.addEntry('a.jpg', parts(), new Date('2026-10-14T22:03:08Z'));
  await zip.addEntry('a.jpg', [Buffer.from('second')], new Date());
  await zip.addEntry('ünïcode name.mp4', [Buffer.from('third')], new Date());
  await zip.finish();

  const archive = new ZipArchive(Buffer.concat(chunks));
  assert.deepEqual(archive.names(), ['a.jpg', 'a (2).jpg', 'ünïcode name.mp4']);
  assert.ok(archive.read('a.jpg').equals(big));
  assert.equal(archive.read('a (2).jpg').toString(), 'second');
  assert.equal(archive.read('ünïcode name.mp4').toString(), 'third');
});
