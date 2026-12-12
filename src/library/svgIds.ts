/**
 * Prefix every `id` in SVG markup and rewrite the local references to it (`href="#id"`,
 * `xlink:href="#id"`, `url(#id)`), so the same artwork can appear several times in one HTML
 * page (canvas, previews, colour variants) without element-id collisions. Pure string transform.
 */
export function scopeSvgIds(markup: string, prefix: string): string {
  const ids = new Set<string>();
  for (const m of markup.matchAll(/\sid\s*=\s*(["'])(.*?)\1/g)) ids.add(m[2]);
  if (!ids.size) return markup;
  return markup
    .replace(/(\sid\s*=\s*)(["'])(.*?)\2/g, (_m, a: string, q: string, id: string) => `${a}${q}${prefix}${id}${q}`)
    .replace(/(\s(?:xlink:)?href\s*=\s*)(["'])#(.*?)\2/g, (m, a: string, q: string, id: string) =>
      ids.has(id) ? `${a}${q}#${prefix}${id}${q}` : m,
    )
    .replace(/url\(\s*(['"]?)#([^)'"\s]+)\1\s*\)/g, (m, _q: string, id: string) => (ids.has(id) ? `url(#${prefix}${id})` : m));
}
