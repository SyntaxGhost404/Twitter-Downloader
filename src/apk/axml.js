// Decoder for Android's compiled ("binary") XML, the format every
// res/*.xml file inside an APK is stored in. Produces a plain element tree:
//   { tag, attrs: { name: value }, children: [] }
// Attribute values are decoded to JS strings/numbers; references are kept
// as "@0x7f0801a2" / "?0x7f0401e3" so callers can tell them apart.

const RES_STRING_POOL = 0x0001;
const RES_XML = 0x0003;
const RES_XML_START_ELEMENT = 0x0102;
const RES_XML_END_ELEMENT = 0x0103;
const RES_XML_RESOURCE_MAP = 0x0180;

const UTF8_FLAG = 1 << 8;

// Framework attribute ids, used when an optimizer stripped attribute names
// from the string pool. Only the ones vector drawables need.
const ANDROID_ATTRS = {
  0x01010003: 'name',
  0x0101031f: 'alpha',
  0x01010155: 'height',
  0x01010159: 'width',
  0x010101b5: 'pivotX',
  0x010101b6: 'pivotY',
  0x01010324: 'scaleX',
  0x01010325: 'scaleY',
  0x01010326: 'rotation',
  0x010103fa: 'translateX',
  0x010103fb: 'translateY',
  0x01010402: 'viewportWidth',
  0x01010403: 'viewportHeight',
  0x01010404: 'fillColor',
  0x01010405: 'pathData',
  0x01010406: 'strokeColor',
  0x01010407: 'strokeWidth',
  0x0101040b: 'strokeLineCap',
  0x0101040c: 'strokeLineJoin',
  0x0101040d: 'strokeMiterLimit',
  0x010104cb: 'strokeAlpha',
  0x010104cc: 'fillAlpha',
  0x0101051e: 'fillType',
};

const RADIX_MULTS = [1 / (1 << 8), 1 / (1 << 15), 1 / (1 << 23), 1 / 2 ** 31];
const DIMEN_UNITS = ['px', 'dp', 'sp', 'pt', 'in', 'mm'];

function readStringPool(buf, at) {
  const headerSize = buf.readUInt16LE(at + 2);
  const count = buf.readUInt32LE(at + 8);
  const flags = buf.readUInt32LE(at + 16);
  const stringsStart = buf.readUInt32LE(at + 20);
  const utf8 = (flags & UTF8_FLAG) !== 0;
  const strings = new Array(count);
  const data = at + stringsStart;
  for (let i = 0; i < count; i++) {
    let p = data + buf.readUInt32LE(at + headerSize + i * 4);
    if (utf8) {
      // utf-16 length (skipped), then utf-8 byte length; each 1 or 2 bytes
      p += buf[p] & 0x80 ? 2 : 1;
      let len = buf[p];
      if (len & 0x80) { len = ((len & 0x7f) << 8) | buf[p + 1]; p += 2; } else p += 1;
      strings[i] = buf.toString('utf8', p, p + len);
    } else {
      let len = buf.readUInt16LE(p);
      if (len & 0x8000) { len = ((len & 0x7fff) << 16) | buf.readUInt16LE(p + 2); p += 4; } else p += 2;
      strings[i] = buf.toString('utf16le', p, p + len * 2);
    }
  }
  return strings;
}

function hex8(n) {
  return '0x' + (n >>> 0).toString(16).padStart(8, '0');
}

function decodeValue(type, data, raw) {
  switch (type) {
    case 0x00: return null;
    case 0x01: return '@' + hex8(data);
    case 0x02: return '?' + hex8(data);
    case 0x03: return raw;
    case 0x04: { const b = Buffer.alloc(4); b.writeUInt32LE(data >>> 0); return b.readFloatLE(0); }
    case 0x05: {
      const value = (data & 0xffffff00) * RADIX_MULTS[(data >> 4) & 3];
      return { value: Math.round(value * 1000) / 1000, unit: DIMEN_UNITS[data & 0xf] || 'px' };
    }
    case 0x10: return data | 0;
    case 0x11: return data >>> 0;
    case 0x12: return data !== 0;
    case 0x1c: case 0x1d: case 0x1e: case 0x1f:
      return '#' + (data >>> 0).toString(16).padStart(8, '0').toUpperCase();
    default: return raw ?? data;
  }
}

export function parseAxml(buf) {
  if (buf.readUInt16LE(0) !== RES_XML) throw new Error('Not a binary XML document');
  let strings = [];
  let resIds = [];
  const root = { tag: '#document', attrs: {}, children: [] };
  const stack = [root];

  let at = buf.readUInt16LE(2);
  while (at < buf.length) {
    const type = buf.readUInt16LE(at);
    const size = buf.readUInt32LE(at + 4);
    if (size === 0) break;

    if (type === RES_STRING_POOL) {
      strings = readStringPool(buf, at);
    } else if (type === RES_XML_RESOURCE_MAP) {
      const n = (size - 8) / 4;
      resIds = Array.from({ length: n }, (_, i) => buf.readUInt32LE(at + 8 + i * 4));
    } else if (type === RES_XML_START_ELEMENT) {
      const ext = at + 16;
      const tag = strings[buf.readUInt32LE(ext + 4)];
      const attrStart = buf.readUInt16LE(ext + 8);
      const attrSize = buf.readUInt16LE(ext + 10);
      const attrCount = buf.readUInt16LE(ext + 12);
      const attrs = {};
      for (let i = 0; i < attrCount; i++) {
        const a = ext + attrStart + i * attrSize;
        const nameIdx = buf.readUInt32LE(a + 4);
        const rawIdx = buf.readUInt32LE(a + 8);
        const dataType = buf[a + 15];
        const data = buf.readUInt32LE(a + 16);
        let name = strings[nameIdx];
        if (!name && resIds[nameIdx]) name = ANDROID_ATTRS[resIds[nameIdx]] || hex8(resIds[nameIdx]);
        const raw = rawIdx === 0xffffffff ? null : strings[rawIdx];
        attrs[name] = decodeValue(dataType, data, raw);
      }
      const el = { tag, attrs, children: [] };
      stack[stack.length - 1].children.push(el);
      stack.push(el);
    } else if (type === RES_XML_END_ELEMENT) {
      stack.pop();
    }
    at += size;
  }
  return root.children[0] || null;
}
