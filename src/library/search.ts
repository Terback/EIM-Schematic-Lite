import type { SymbolDef } from '../types';

/**
 * Familiar electrical-engineering names for the physical EIM instruments and the battery pack, so
 * "DC voltage source", "oscilloscope" or "multimeter" also find the product to put on a breadboard.
 * Search data only (by base symbol id): never written into symbol definitions, so projects that
 * embed an official definition are unaffected. Matched like keywords, so an exact schematic name
 * ("DC Voltage Source") still comes first.
 */
export const SEARCH_ALIASES: Record<string, string[]> = {
  'eim-mego': ['DC voltage source', 'DC source', 'power supply', 'adjustable voltage', 'variable DC source', 'physical'],
  'eim-mego-dual': ['Dual power supply', 'Dual DC supply', 'Bipolar power supply', 'Positive and negative supply', 'Split supply', 'Dual voltage source', 'physical'],
  'eim-zoolark': ['AC voltage source', 'AC source', 'signal generator', 'function generator', 'oscilloscope', 'scope', 'sine wave', 'square wave', 'triangle wave', 'physical'],
  'eim-vego': ['multimeter', 'DMM', 'voltmeter', 'ammeter', 'ohmmeter', 'voltage meter', 'current meter', 'resistance meter', 'physical'],
  'bb-battery-pack': ['battery', 'battery holder', 'battery pack', 'AA battery', '9V battery', 'physical'],
};
const aliasesOf = (s: SymbolDef) => {
  const base = s.id.replace(/--earlier(-\d+)?$/, '');
  return SEARCH_ALIASES[/^bb-battery-/.test(base) ? 'bb-battery-pack' : base] ?? [];
};

/** Lower-cased searchable text of a symbol: names, category, metadata and keywords. */
export function searchText(s: SymbolDef): string {
  return [
    s.name,
    s.refPrefix,
    s.category,
    s.manufacturer,
    s.product,
    s.family,
    s.representation,
    s.description,
    s.defaultValue,
    ...(s.keywords ?? []),
    ...aliasesOf(s),
  ]
    .filter((x): x is string => typeof x === 'string' && !!x)
    .join(' ')
    .toLowerCase();
}

/**
 * Rank symbols against a query. Every term must occur somewhere (name, category, manufacturer,
 * product, family, representation, description, keywords …). Ranking, strongest first:
 *  1. the exact component name, then the exact model / product name or part number;
 *  2. the name starting with / containing the query, then the product containing it;
 *  3. a keyword equal to the query, then a keyword starting with it;
 *  4. the description stating the whole phrase (what the part IS, not only a tag), the reference
 *     prefix, the category.
 * Descriptive keyword matches therefore never outrank a name or model match. Ties keep the
 * library order.
 */
export function searchSymbols(query: string, list: SymbolDef[]): SymbolDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  const terms = q.split(/\s+/);
  const scored: { s: SymbolDef; score: number }[] = [];
  for (const s of list) {
    const hay = searchText(s);
    if (!terms.every((t) => hay.includes(t))) continue;
    const name = s.name.toLowerCase();
    const product = s.product?.toLowerCase() ?? '';
    const keywords = [...(s.keywords ?? []), ...aliasesOf(s)].map((k) => k.toLowerCase());
    let score = 0;
    if (name === q) score += 1000;
    else if (product === q) score += 800;
    if (name.startsWith(q)) score += 100;
    else if (name.includes(q)) score += 50;
    else if (terms.every((t) => name.includes(t))) score += 40;
    if (product.includes(q)) score += 35;
    if (keywords.includes(q)) score += 30;
    else if (keywords.some((k) => k.startsWith(q))) score += 20;
    if (s.description?.toLowerCase().includes(q)) score += 10;
    if (s.refPrefix.toLowerCase() === q) score += 20;
    if (s.category.toLowerCase().includes(q)) score += 10;
    scored.push({ s, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((x) => x.s);
}
