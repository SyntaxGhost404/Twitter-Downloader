// Minimal read-only ZIP reader. Enough for APK / APKS containers:
// stored and deflated entries, no ZIP64, no encryption.

import { inflateRawSync } from 'node:zlib';

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

export class ZipArchive {
  constructor(buf) {
    this.buf = buf;
    this.entries = new Map();
    this.#readDirectory();
  }

  #readDirectory() {
    const buf = this.buf;
    // The end-of-central-directory record sits in the last 22..65557 bytes.
    const stop = Math.max(0, buf.length - 65557);
    let eocd = -1;
    for (let i = buf.length - 22; i >= stop; i--) {
      if (buf.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Not a zip archive (no end of central directory)');

    const count = buf.readUInt16LE(eocd + 10);
    let ptr = buf.readUInt32LE(eocd + 16);
    if (ptr === 0xffffffff || count === 0xffff) throw new Error('ZIP64 archives are not supported');

    for (let n = 0; n < count; n++) {
      if (buf.readUInt32LE(ptr) !== CEN_SIG) throw new Error(`Corrupt central directory at ${ptr}`);
      const method = buf.readUInt16LE(ptr + 10);
      const compressedSize = buf.readUInt32LE(ptr + 20);
      const size = buf.readUInt32LE(ptr + 24);
      const nameLen = buf.readUInt16LE(ptr + 28);
      const extraLen = buf.readUInt16LE(ptr + 30);
      const commentLen = buf.readUInt16LE(ptr + 32);
      const offset = buf.readUInt32LE(ptr + 42);
      const name = buf.toString('utf8', ptr + 46, ptr + 46 + nameLen);
      this.entries.set(name, { name, method, compressedSize, size, offset });
      ptr += 46 + nameLen + extraLen + commentLen;
    }
  }

  has(name) {
    return this.entries.has(name);
  }

  names() {
    return [...this.entries.keys()];
  }

  read(name) {
    const e = this.entries.get(name);
    if (!e) throw new Error(`Entry not found: ${name}`);
    const buf = this.buf;
    if (buf.readUInt32LE(e.offset) !== LOC_SIG) throw new Error(`Bad local header for ${name}`);
    const start = e.offset + 30 + buf.readUInt16LE(e.offset + 26) + buf.readUInt16LE(e.offset + 28);
    const raw = buf.subarray(start, start + e.compressedSize);
    if (e.method === 0) return raw;
    if (e.method === 8) return inflateRawSync(raw);
    throw new Error(`Unsupported compression method ${e.method} for ${name}`);
  }
}
