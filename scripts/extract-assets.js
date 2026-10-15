#!/usr/bin/env node
// Rebuilds public/generated/ (icon sprite + Chirp fonts) from the X package
// in the repository root.  Usage: node scripts/extract-assets.js [--force]

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureAssets } from '../src/apk/extract.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const force = process.argv.includes('--force');

const result = ensureAssets({
  root,
  outDir: path.join(root, 'public', 'generated'),
  force,
  log: (msg) => console.log(`[assets] ${msg}`),
});

switch (result.status) {
  case 'ready':
    console.log('[assets] already up to date (use --force to rebuild)');
    break;
  case 'extracted':
    if (result.meta.missing.length) console.log(`[assets] not found in package: ${result.meta.missing.join(', ')}`);
    break;
  case 'pointer':
    console.log(`[assets] ${path.basename(result.source)} is a Git LFS pointer. Run "git lfs pull" first.`);
    console.log('[assets] Falling back to the bundled icon set and system fonts.');
    break;
  case 'missing':
    console.log('[assets] no .apks/.apk found in the project root; using the bundled icon set.');
    break;
  case 'failed':
    console.error(`[assets] extraction failed: ${result.error}`);
    process.exitCode = 1;
    break;
}
