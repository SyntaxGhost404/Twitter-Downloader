// Decodes real resources when the X package is present (it's in Git LFS).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findPackage, isLfsPointer } from '../src/apk/extract.js';
import { ZipArchive } from '../src/apk/zip.js';
import { parseAxml } from '../src/apk/axml.js';
import { vectorToSymbol } from '../src/apk/vector.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = findPackage(root);
const usable = source && fs.existsSync(source) && !isLfsPointer(source);

test('vector drawables convert to SVG symbols', { skip: !usable && 'X package not available (git lfs pull)' }, () => {
  let pkg = new ZipArchive(fs.readFileSync(source));
  if (pkg.has('base.apk')) pkg = new ZipArchive(pkg.read('base.apk'));

  const heart = parseAxml(pkg.read('res/drawable/ic_vector_heart_stroke.xml'));
  assert.equal(heart.tag, 'vector');
  assert.equal(heart.attrs.viewportWidth, 24);
  assert.match(heart.children[0].attrs.pathData, /^M17\.0615/);
  const svg = vectorToSymbol(heart, 'like');
  assert.match(svg, /^<symbol id="like" viewBox="0 0 24 24"><path d="M17\.0615[^"]+" fill="currentColor"\/><\/symbol>$/);

  const manifest = parseAxml(pkg.read('AndroidManifest.xml'));
  assert.equal(manifest.attrs.package, 'com.twitter.android');
});

test('gradient fills resolve for the gold badge', { skip: !usable && 'X package not available (git lfs pull)' }, () => {
  let pkg = new ZipArchive(fs.readFileSync(source));
  if (pkg.has('base.apk')) pkg = new ZipArchive(pkg.read('base.apk'));
  const tree = parseAxml(pkg.read('res/drawable/ic_vector_verified_business.xml'));
  const svg = vectorToSymbol(tree, 'gold', 'color', (ref) => {
    const refs = [];
    (function walk(el) {
      for (const v of Object.values(el.attrs)) if (typeof v === 'string' && v.startsWith('@') && !refs.includes(v)) refs.push(v);
      el.children.forEach(walk);
    })(tree);
    return parseAxml(pkg.read(`res/drawable/$ic_vector_verified_business__${refs.indexOf(ref)}.xml`));
  });
  assert.match(svg, /<linearGradient id="gold-grad0"/);
  assert.match(svg, /fill="url\(#gold-grad0\)"/);
});
