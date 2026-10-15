// Converts a decoded Android <vector> drawable into an SVG <symbol>.
// mode "mono": every painted path uses currentColor (tintable icon).
// mode "color": literal colors are kept, theme references fall back to currentColor.

const CAPS = ['butt', 'round', 'square'];
const JOINS = ['miter', 'round', 'bevel'];

const num = (v, d = 0) => (typeof v === 'number' ? v : typeof v === 'object' && v ? v.value : d);
const fmt = (n) => String(Math.round(n * 1e4) / 1e4);

function escapeAttr(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function argb(value) {
  return { color: '#' + value.slice(3), opacity: parseInt(value.slice(1, 3), 16) / 255 };
}

// Inline <aapt:attr> gradients are compiled into separate drawables.
function gradientDef(tree, id) {
  const a = tree.attrs;
  const stops = tree.children
    .filter((c) => c.tag === 'item')
    .map((c) => {
      const { color, opacity } = argb(c.attrs.color);
      const op = opacity < 1 ? ` stop-opacity="${fmt(opacity)}"` : '';
      return `<stop offset="${fmt(num(c.attrs.offset))}" stop-color="${color}"${op}/>`;
    })
    .join('');
  if (a.type === 1) {
    return `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${fmt(num(a.centerX))}" cy="${fmt(num(a.centerY))}" r="${fmt(num(a.gradientRadius))}">${stops}</radialGradient>`;
  }
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${fmt(num(a.startX))}" y1="${fmt(num(a.startY))}" x2="${fmt(num(a.endX))}" y2="${fmt(num(a.endY))}">${stops}</linearGradient>`;
}

function paint(value, mode, ctx) {
  if (value == null) return null;
  if (typeof value === 'string' && /^#[0-9A-F]{8}$/i.test(value)) {
    const { color, opacity } = argb(value);
    if (opacity === 0) return null;
    return { color: mode === 'mono' ? 'currentColor' : color, opacity };
  }
  if (mode === 'color' && typeof value === 'string' && value.startsWith('@') && ctx.resolveRef) {
    const ref = ctx.resolveRef(value);
    if (ref && ref.tag === 'gradient') {
      const id = `${ctx.prefix}-grad${ctx.grads++}`;
      ctx.defs += gradientDef(ref, id);
      return { color: `url(#${id})`, opacity: 1 };
    }
  }
  // theme attributes / color state lists: let the page decide the color
  return { color: 'currentColor', opacity: 1 };
}

function pathToSvg(attrs, mode, ctx) {
  const d = attrs.pathData;
  if (!d) return '';
  const out = [`d="${escapeAttr(d)}"`];
  const fill = paint(attrs.fillColor, mode, ctx);
  if (fill) {
    out.push(`fill="${fill.color}"`);
    const op = fill.opacity * (attrs.fillAlpha ?? 1);
    if (op < 1) out.push(`fill-opacity="${fmt(op)}"`);
  } else {
    out.push('fill="none"');
  }
  const ft = attrs.fillType;
  if (ft === 1 || ft === 'evenOdd') out.push('fill-rule="evenodd"');
  const stroke = paint(attrs.strokeColor, mode, ctx);
  if (stroke) {
    out.push(`stroke="${stroke.color}"`, `stroke-width="${fmt(num(attrs.strokeWidth, 0))}"`);
    const op = stroke.opacity * (attrs.strokeAlpha ?? 1);
    if (op < 1) out.push(`stroke-opacity="${fmt(op)}"`);
    if (attrs.strokeLineCap != null) out.push(`stroke-linecap="${CAPS[attrs.strokeLineCap] || 'butt'}"`);
    if (attrs.strokeLineJoin != null) out.push(`stroke-linejoin="${JOINS[attrs.strokeLineJoin] || 'miter'}"`);
    if (attrs.strokeMiterLimit != null) out.push(`stroke-miterlimit="${fmt(num(attrs.strokeMiterLimit, 4))}"`);
  }
  return `<path ${out.join(' ')}/>`;
}

function groupTransform(a) {
  const px = num(a.pivotX), py = num(a.pivotY);
  const tx = num(a.translateX), ty = num(a.translateY);
  const r = num(a.rotation), sx = num(a.scaleX, 1), sy = num(a.scaleY, 1);
  if (!px && !py && !tx && !ty && !r && sx === 1 && sy === 1) return '';
  return `translate(${fmt(tx + px)} ${fmt(ty + py)}) rotate(${fmt(r)}) scale(${fmt(sx)} ${fmt(sy)}) translate(${fmt(-px)} ${fmt(-py)})`;
}

function renderChildren(children, mode, ctx) {
  let html = '';
  let clipOpen = 0;
  for (const el of children) {
    if (el.tag === 'path') {
      html += pathToSvg(el.attrs, mode, ctx);
    } else if (el.tag === 'group') {
      const t = groupTransform(el.attrs);
      const inner = renderChildren(el.children, mode, ctx);
      html += t ? `<g transform="${t}">${inner}</g>` : `<g>${inner}</g>`;
    } else if (el.tag === 'clip-path' && el.attrs.pathData) {
      // A clip-path clips every following sibling inside the same group.
      const id = `${ctx.prefix}-clip${ctx.clips++}`;
      ctx.defs += `<clipPath id="${id}"><path d="${escapeAttr(el.attrs.pathData)}"/></clipPath>`;
      html += `<g clip-path="url(#${id})">`;
      clipOpen++;
    }
  }
  return html + '</g>'.repeat(clipOpen);
}

export function vectorToSymbol(tree, id, mode = 'mono', resolveRef = null) {
  if (!tree || tree.tag !== 'vector') throw new Error(`${id}: not a vector drawable`);
  const a = tree.attrs;
  const w = num(a.viewportWidth, num(a.width, 24));
  const h = num(a.viewportHeight, num(a.height, 24));
  const ctx = { prefix: id, clips: 0, grads: 0, defs: '', resolveRef };
  const body = renderChildren(tree.children, mode, ctx);
  const defs = ctx.defs ? `<defs>${ctx.defs}</defs>` : '';
  const alpha = a.alpha != null && a.alpha < 1 ? ` opacity="${fmt(a.alpha)}"` : '';
  return `<symbol id="${id}" viewBox="0 0 ${fmt(w)} ${fmt(h)}"${alpha}>${defs}${body}</symbol>`;
}
