import type { SymbolDef } from '../types';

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
  ]
    .filter((x): x is string => typeof x === 'string' && !!x)
    .join(' ')
    .toLowerCase();
}

/**
 * Rank symbols against a query. Every term must occur somewhere (name, category, manufacturer,
 * product, family, representation, description, keywords …); ranking favours name prefix >
 * name contains > product / keyword matches.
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
    let score = 0;
    if (name.startsWith(q)) score += 100;
    else if (name.includes(q)) score += 50;
    else if (terms.every((t) => name.includes(t))) score += 40;
    if (s.product?.toLowerCase().includes(q)) score += 35;
    if ((s.keywords ?? []).some((k) => k.toLowerCase().startsWith(q))) score += 30;
    if (s.refPrefix.toLowerCase() === q) score += 20;
    if (s.category.toLowerCase().includes(q)) score += 10;
    scored.push({ s, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((x) => x.s);
}
