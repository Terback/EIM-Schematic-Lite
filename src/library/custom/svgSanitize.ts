// Sanitise untrusted SVG markup (imported files, custom symbols inside project files).
// Allow-list based: unknown elements are dropped, event handlers and external references removed.

const ALLOWED_TAGS = new Set([
  'svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan',
  'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'use', 'symbol', 'pattern',
  'marker', 'image', 'title', 'desc',
]);

const DROP_TAGS = new Set(['title', 'desc']);

const ALLOWED_ATTRS = new Set([
  'id', 'class', 'style', 'transform', 'd', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'rx', 'ry',
  'width', 'height', 'points', 'viewbox', 'preserveaspectratio', 'fill', 'fill-opacity', 'fill-rule',
  'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray',
  'stroke-dashoffset', 'stroke-miterlimit', 'opacity', 'font-size', 'font-family', 'font-weight',
  'font-style', 'text-anchor', 'dominant-baseline', 'dx', 'dy', 'href', 'xlink:href', 'offset',
  'stop-color', 'stop-opacity', 'gradientunits', 'gradienttransform', 'fx', 'fy', 'clip-path',
  'clip-rule', 'mask', 'clippathunits', 'maskunits', 'patternunits', 'patterntransform', 'markerwidth',
  'markerheight', 'refx', 'refy', 'orient', 'marker-start', 'marker-mid', 'marker-end', 'color',
  'visibility', 'display', 'vector-effect', 'letter-spacing', 'overflow', 'color', 'spreadmethod',
  'markerunits', 'textlength', 'lengthadjust', 'shape-rendering',
]);

const SAFE_IMAGE = /^data:image\/(png|jpe?g|gif|webp);base64,[a-z0-9+/=\s]+$/i;

function safeUrlRefs(value: string): boolean {
  // Only allow url(#local) references.
  const re = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(value))) if (!m[2].startsWith('#')) return false;
  return true;
}

function cleanStyle(style: string): string {
  return style
    .split(';')
    .map((d) => d.trim())
    .filter((d) => d && !/expression|javascript:|@import|behavior|-moz-binding/i.test(d) && safeUrlRefs(d))
    .join(';');
}

/** Inline simple `.class { … }` rules from <style> blocks (common in exported SVGs). */
function inlineClassStyles(root: Element) {
  const rules = new Map<string, string>();
  for (const st of Array.from(root.querySelectorAll('style'))) {
    const css = (st.textContent ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
    const re = /([^{}]+)\{([^}]*)\}/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(css))) {
      const decls = cleanStyle(m[2]);
      for (const sel of m[1].split(',')) {
        const s = sel.trim();
        if (/^\.[\w-]+$/.test(s)) rules.set(s.slice(1), (rules.get(s.slice(1)) ?? '') + decls + ';');
      }
    }
  }
  if (!rules.size) return;
  for (const el of Array.from(root.querySelectorAll('[class]'))) {
    const extra = (el.getAttribute('class') ?? '')
      .split(/\s+/)
      .map((c) => rules.get(c) ?? '')
      .join('');
    if (extra) el.setAttribute('style', extra + (el.getAttribute('style') ?? ''));
  }
}

function sanitizeElement(el: Element, idPrefix: string): void {
  for (const child of Array.from(el.children)) {
    const tag = child.tagName.toLowerCase().replace(/^svg:/, '');
    if (!ALLOWED_TAGS.has(tag) || DROP_TAGS.has(tag)) {
      child.remove();
      continue;
    }
    for (const attr of Array.from(child.attributes)) {
      const name = attr.name.toLowerCase();
      let v = attr.value;
      if (name.startsWith('on') || !ALLOWED_ATTRS.has(name)) {
        child.removeAttribute(attr.name);
        continue;
      }
      if (/javascript:|vbscript:/i.test(v)) {
        child.removeAttribute(attr.name);
        continue;
      }
      if (name === 'href' || name === 'xlink:href') {
        const ok = v.startsWith('#') || (tag === 'image' && SAFE_IMAGE.test(v));
        if (!ok) {
          child.removeAttribute(attr.name);
          continue;
        }
        if (v.startsWith('#') && idPrefix) v = `#${idPrefix}${v.slice(1)}`;
        if (name === 'xlink:href') {
          child.removeAttribute(attr.name);
          child.setAttribute('href', v);
          continue;
        }
      }
      if (name === 'style') v = cleanStyle(v);
      else if (!safeUrlRefs(v)) {
        child.removeAttribute(attr.name);
        continue;
      }
      if (idPrefix) {
        if (name === 'id') v = idPrefix + v;
        v = v.replace(/url\(\s*(['"]?)#([^)'"]+)\1\s*\)/g, (_m, _q, id) => `url(#${idPrefix}${id})`);
      }
      child.setAttribute(attr.name === 'xlink:href' ? 'href' : attr.name, v);
    }
    sanitizeElement(child, idPrefix);
  }
}

export interface SanitizedSvg {
  inner: string;
  viewBox: { x: number; y: number; w: number; h: number };
}

/** Parse and sanitise a full SVG document. Throws if it is not a valid SVG. */
export function sanitizeSvgDocument(text: string, idPrefix = ''): SanitizedSvg {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== 'svg' || doc.querySelector('parsererror')) {
    throw new Error('Not a valid SVG file');
  }
  inlineClassStyles(root);
  sanitizeElement(root, idPrefix);

  let vb = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number);
  if (vb.length !== 4 || vb.some((n) => !Number.isFinite(n)) || vb[2] <= 0 || vb[3] <= 0) {
    const w = parseFloat(root.getAttribute('width') ?? '') || 100;
    const h = parseFloat(root.getAttribute('height') ?? '') || 100;
    vb = [0, 0, w, h];
  }
  const ser = new XMLSerializer();
  const inner = Array.from(root.childNodes)
    .filter((n) => n.nodeType === 1)
    .map((n) => ser.serializeToString(n))
    .join('')
    // XMLSerializer adds xmlns on top-level children; harmless but noisy.
    .replace(/ xmlns="http:\/\/www\.w3\.org\/2000\/svg"/g, '');
  return { inner, viewBox: { x: vb[0], y: vb[1], w: vb[2], h: vb[3] } };
}

/** Sanitise a symbol body fragment (markup without a root <svg>). */
export function sanitizeFragment(markup: string): string {
  const wrapped = `<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`;
  try {
    return sanitizeSvgDocument(wrapped).inner;
  } catch {
    return '';
  }
}
