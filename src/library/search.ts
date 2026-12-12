import type { SymbolDef } from '../types';

/** Rank symbols against a query: name prefix > name contains > keyword/prefix match. */
export function searchSymbols(query: string, list: SymbolDef[]): SymbolDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  const terms = q.split(/\s+/);
  const scored: { s: SymbolDef; score: number }[] = [];
  for (const s of list) {
    const name = s.name.toLowerCase();
    const hay = [name, s.refPrefix.toLowerCase(), s.category.toLowerCase(), ...(s.keywords ?? [])].join(' ');
    if (!terms.every((t) => hay.includes(t))) continue;
    let score = 0;
    if (name.startsWith(q)) score += 100;
    else if (name.includes(q)) score += 50;
    if ((s.keywords ?? []).some((k) => k.startsWith(q))) score += 30;
    if (s.refPrefix.toLowerCase() === q) score += 20;
    scored.push({ s, score });
  }
  return scored.sort((a, b) => b.score - a.score).map((x) => x.s);
}
