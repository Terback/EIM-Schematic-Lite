// v0.9.2: placing an official symbol always uses the current library version, even when the
// document embeds an older copy of it; parts using the older copy keep it (renamed), so their
// artwork and anchors never change.
import { describe, expect, it } from 'vitest';
import type { SchematicDoc, SymbolDef } from '../types';
import { checkSymbolFile } from '../library/symbolCheck';
import { parseProject, parseSymbolDef, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';
import { EARLIER_SUFFIX, addComponent, adoptLibrarySymbol, createComponent, emptyDoc, extractClipboard, pasteClipboard, sameSymbolDef } from './tools/docOps';
import { resolveSymbol } from '../library/registry';
import { renderScene } from './renderer/scene';
import { THEMES } from './renderer/themes';

const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/**/*.symbol.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\/library\//, ''), v],
  ),
);
/** Exactly what the official loader produces for a file. */
const official = (path: string): SymbolDef => {
  const { symbol } = checkSymbolFile(JSON.parse(RAW[path]));
  const sym = parseSymbolDef(symbol)!;
  return { ...sym, official: true, ...(path.startsWith('eim/') ? { library: 'eim' as const } : {}) } as SymbolDef;
};
const LIB = Object.fromEntries(Object.keys(RAW).map((p) => [official(p).id, official(p)]));
const ZOOLARK = LIB['eim-zoolark'];
const VEGO = LIB['eim-vego'];

/** An "older" copy of a library symbol: other artwork and an anchor moved, as a project embeds it. */
const olderCopy = (sym: SymbolDef): SymbolDef => {
  const { official: _o, library: _l, ...rest } = sym;
  return { ...rest, body: '<rect x="-40" y="-30" width="80" height="60" fill="#888"/>', pins: rest.pins.map((p, i) => (i === 0 ? { ...p, x: p.x - 10 } : p)) };
};
const getSymOf = (doc: SchematicDoc) => (id: string) => resolveSymbol(id, doc.symbols, LIB);
const place = (doc: SchematicDoc, sym: SymbolDef, x = 0, y = 0) => {
  const c = createComponent(doc, sym, { x, y });
  return { doc: addComponent(doc, c, sym), c };
};
const roundTrip = (doc: SchematicDoc) => parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;

describe('placing official symbols uses the library version', () => {
  it('a saved and reopened copy of every official symbol counts as the same definition (no spurious earlier copies)', () => {
    for (const sym of Object.values(LIB)) {
      const { doc } = place(emptyDoc(), sym);
      const back = roundTrip(doc);
      expect(sameSymbolDef(back.symbols[sym.id], sym), sym.id).toBe(true);
      const again = place(back, sym, 300, 0).doc;
      expect(Object.keys(again.symbols), sym.id).toEqual([sym.id]);
      expect(again.components.every((c) => c.symbolId === sym.id)).toBe(true);
    }
  });

  it('a new Zoolark gets the library artwork; the older Zoolark keeps its embedded copy and anchors', () => {
    const old = olderCopy(ZOOLARK);
    const a = place(emptyDoc(), old, 0, 0);
    const doc0 = roundTrip(a.doc);
    const oldPins = JSON.stringify(doc0.symbols['eim-zoolark'].pins);
    const { doc, c } = place(doc0, ZOOLARK, 400, 0);
    const earlier = `eim-zoolark${EARLIER_SUFFIX}`;
    expect(Object.keys(doc.symbols).sort()).toEqual(['eim-zoolark', earlier]);
    expect(doc.symbols['eim-zoolark']).toBe(ZOOLARK);
    expect(doc.symbols[earlier].body).toBe(old.body);
    expect(JSON.stringify(doc.symbols[earlier].pins)).toBe(oldPins);
    expect(doc.components.find((k) => k.id === a.c.id)!.symbolId).toBe(earlier);
    expect(doc.components.find((k) => k.id === c.id)!.symbolId).toBe('eim-zoolark');
    // The scene draws the new instance from the library artwork and the old one from its copy.
    const svg = renderScene(doc, { theme: THEMES.monochrome, getSym: getSymOf(doc) });
    expect(svg).toContain('fill="#888"');
    expect(svg).toContain('screen-clip');
    // A second placement reuses the same definitions; saving and reopening keeps both.
    const twice = place(doc, ZOOLARK, 800, 0).doc;
    expect(Object.keys(twice.symbols).sort()).toEqual(['eim-zoolark', earlier]);
    const back = roundTrip(twice);
    expect(back.components.map((k) => k.symbolId)).toEqual([earlier, 'eim-zoolark', 'eim-zoolark']);
    expect(sameSymbolDef(back.symbols['eim-zoolark'], ZOOLARK)).toBe(true);
  });

  it('an older copy no part uses is simply replaced', () => {
    const doc = { ...emptyDoc(), symbols: { 'eim-vego': olderCopy(VEGO) } };
    const next = adoptLibrarySymbol(doc, VEGO);
    expect(next.symbols).toEqual({ 'eim-vego': VEGO });
  });

  it('custom (non-official) symbols keep the earlier behaviour', () => {
    const custom = { ...olderCopy(VEGO), id: 'my-meter', name: 'My meter' };
    const a = place(emptyDoc(), custom);
    const changed = { ...custom, body: '<circle r="5"/>' };
    const doc = place(a.doc, changed, 200, 0).doc;
    expect(Object.keys(doc.symbols)).toEqual(['my-meter']);
  });

  it('pasting an older copy never replaces the library version in the document', () => {
    const src = place(emptyDoc(), olderCopy(VEGO)).doc;
    const clip = extractClipboard(src, new Set(src.components.map((c) => c.id)));
    const dst = place(emptyDoc(), VEGO).doc;
    const { doc } = pasteClipboard(dst, clip, { x: 200, y: 0 }, getSymOf(dst));
    expect(doc.symbols['eim-vego']).toBe(VEGO);
    const earlier = `eim-vego${EARLIER_SUFFIX}`;
    expect(doc.symbols[earlier].body).toBe(olderCopy(VEGO).body);
    expect(doc.components.map((c) => c.symbolId)).toEqual(['eim-vego', earlier]);
    // Pasting the same older copy again reuses that earlier copy.
    const again = pasteClipboard(doc, clip, { x: 400, y: 0 }, getSymOf(doc)).doc;
    expect(Object.keys(again.symbols).sort()).toEqual(['eim-vego', earlier]);
    // Pasting the library version itself changes nothing.
    const same = extractClipboard(dst, new Set(dst.components.map((c) => c.id)));
    expect(Object.keys(pasteClipboard(dst, same, { x: 0, y: 200 }, getSymOf(dst)).doc.symbols)).toEqual(['eim-vego']);
  });
});
