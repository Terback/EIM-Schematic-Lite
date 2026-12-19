import { describe, expect, it } from 'vitest';

import type { SymbolDef } from '../types';
import { checkLibraryPath, checkManifest, checkSymbol, checkSymbolFile, unsafeMarkupReasons } from './symbolCheck';
import {
  libraryToFile,
  parseLibraryFile,
  parseSymbolFile,
  planImport,
  symbolToFile,
  uniqueSymbolId,
  withSymbolId,
} from './symbolFiles';
import { libraryUrl, loadOfficialLibrary } from './official';
import { scopeSvgIds } from './svgIds';
import { searchSymbols } from './search';
import { generateIcSymbol } from './custom/icGenerator';
import { BUILTIN_SYMBOLS } from './builtin/symbols';
import { parseProject, serializeProject } from '../persistence/serialize';
import { DEFAULT_SETTINGS } from '../store/editorStore';
import { addComponent, createComponent, emptyDoc } from '../editor/tools/docOps';
import { renderScene } from '../editor/renderer/scene';
const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');
import { THEMES } from '../editor/renderer/themes';

// Repository library files as text, keyed by path relative to public/ (e.g. "library/manifest.json").
const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/**/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\//, ''), v],
  ),
);
const readPublic = (rel: string): string | undefined => RAW[rel];

/** A generic illustration fixture (not a real product): gradient id + explicit colours. */
const illustration = (id = 'fixture-illustration'): SymbolDef => ({
  id,
  name: 'Fixture Board',
  category: 'Other Components',
  refPrefix: 'U',
  defaultValue: 'Board',
  kind: 'svg',
  representation: 'illustration',
  manufacturer: 'Fixture Co',
  product: 'FX-1',
  family: 'Fixtures',
  description: 'Test fixture',
  version: '2.1',
  keywords: ['fixture'],
  body: '<defs><linearGradient id="g"><stop offset="0" stop-color="#ff0000"/></linearGradient></defs><rect x="-20" y="-10" width="40" height="20" fill="url(#g)" stroke="none"/><circle cx="0" cy="0" r="3" fill="#00ff00"/>',
  pins: [
    { id: 'a', x: -30, y: 0, name: 'IN' },
    { id: 'b', x: 30, y: 0, name: 'OUT' },
  ],
  bounds: { x: -30, y: -10, w: 60, h: 20 },
  refPos: { x: 0, y: -17 },
  valuePos: { x: 0, y: 17 },
});

describe('symbol validation', () => {
  it('accepts generated IC symbols, fixtures and serialised built-ins', () => {
    const ic = generateIcSymbol({ id: 'ic-x', name: 'IC', refPrefix: 'U', pins: [{ number: '1', name: 'A', side: 'left' }] });
    expect(checkSymbol(ic)).toEqual([]);
    expect(checkSymbol(illustration())).toEqual([]);
    for (const b of BUILTIN_SYMBOLS) expect(checkSymbol({ ...b, kind: 'svg' }), b.id).toEqual([]);
  });

  it('rejects unsafe markup and external references', () => {
    const bad = [
      '<script>alert(1)</script>',
      '<rect onload="x()"/>',
      '<a href="javascript:alert(1)"><rect/></a>',
      '<image href="https://example.com/x.png"/>',
      '<rect style="fill:url(https://example.com/a)"/>',
      '<foreignObject><div/></foreignObject>',
      '<!DOCTYPE x [<!ENTITY e "x">]>',
      '<style>@import url(x.css)</style>',
    ];
    for (const m of bad) expect(unsafeMarkupReasons(m), m).not.toEqual([]);
    expect(unsafeMarkupReasons('<use href="#local"/><rect fill="url(#g)"/>')).toEqual([]);
    expect(unsafeMarkupReasons('<image href="data:image/png;base64,AAAA"/>')).toEqual([]);
  });

  it('rejects bad numbers, ids and duplicate pins', () => {
    expect(checkSymbol({ ...illustration(), id: '../evil' }).join()).toMatch(/id/);
    expect(checkSymbol({ ...illustration(), bounds: { x: 0, y: 0, w: -1, h: 5 } }).join()).toMatch(/bounds/);
    expect(checkSymbol({ ...illustration(), pins: [{ id: '1', x: NaN, y: 0 }] }).join()).toMatch(/finite/);
    expect(checkSymbol({ ...illustration(), pins: [{ id: '1', x: '5', y: 0 }] }).join()).toMatch(/finite/);
    expect(checkSymbol({ ...illustration(), pins: [{ id: '1', x: 0, y: 0 }, { id: '1', x: 10, y: 0 }] }).join()).toMatch(/duplicate pin/);
    expect(checkSymbol({ ...illustration(), representation: 'photo' }).join()).toMatch(/representation/);
  });

  it('library paths must stay inside the library folder', () => {
    expect(checkLibraryPath('symbols/a/b.symbol.json')).toBeNull();
    for (const p of ['../x.symbol.json', '/abs.symbol.json', 'a/../../b.symbol.json', 'https://x/y.symbol.json', 'a\\b.symbol.json', 'a//b.symbol.json', 'a/./b.symbol.json', 'x.json']) {
      expect(checkLibraryPath(p), p).not.toBeNull();
    }
  });

  it('manifest validation reports duplicates and bad paths but keeps valid entries', () => {
    const ok = { id: 'a', name: 'A', category: 'Power', path: 'symbols/a.symbol.json' };
    const r = checkManifest({
      format: 'schematic-lite-manifest',
      schemaVersion: 1,
      library: 'Standard Library',
      symbols: [ok, { ...ok, path: 'symbols/b.symbol.json' }, { ...ok, id: 'c', path: '../c.symbol.json' }],
    });
    expect(r.entries.map((e) => e.id)).toEqual(['a']);
    expect(r.errors.join()).toMatch(/duplicate id/);
    expect(r.errors.join()).toMatch(/relative|\.\./);
    expect(checkManifest({ format: 'nope', schemaVersion: 1, symbols: [] }).errors.length).toBeGreaterThan(0);
  });
});

describe('.symbol.json and .library.json', () => {
  it('round-trips a symbol exactly (IC spec, artwork, pin ids, metadata)', () => {
    const ic = generateIcSymbol({ id: 'ic-roundtrip', name: 'Round', refPrefix: 'U', pins: [{ id: 'p1', number: '1', name: 'VCC', side: 'left' }] });
    const back = parseSymbolFile(symbolToFile(ic));
    expect(back.ic).toEqual(ic.ic);
    expect(back.pins).toEqual(ic.pins);
    const fx = parseSymbolFile(symbolToFile({ ...illustration(), official: true }));
    expect(fx).toMatchObject({ representation: 'illustration', manufacturer: 'Fixture Co', product: 'FX-1', family: 'Fixtures', version: '2.1' });
    expect(fx.body).toContain('url(#g)');
    expect(fx.official).toBeUndefined(); // never trusted from files
    expect(symbolToFile({ ...illustration(), official: true })).not.toContain('"official"');
  });

  it('rejects unsafe symbol files with a reason', () => {
    const evil = JSON.parse(symbolToFile(illustration()));
    evil.symbol.body = '<rect onclick="steal()"/>';
    expect(() => parseSymbolFile(JSON.stringify(evil))).toThrow(/event handler/);
    expect(() => parseSymbolFile('{"format":"other"}')).toThrow(/not a symbol file/i);
    expect(() => parseSymbolFile('not json')).toThrow(/JSON/);
  });

  it('library packs import valid symbols and list invalid ones', () => {
    const text = libraryToFile([illustration('one'), illustration('two')], 'Pack');
    const raw = JSON.parse(text);
    raw.symbols.push({ ...illustration('three'), body: '<script>x</script>' });
    raw.symbols.push(illustration('one')); // duplicate in pack
    const r = parseLibraryFile(JSON.stringify(raw));
    expect(r.name).toBe('Pack');
    expect(r.symbols.map((s) => s.id)).toEqual(['one', 'two']);
    expect(r.invalid).toHaveLength(2);
  });

  it('conflicts: replace, keep both (new id) or skip; official ids are never replaced', () => {
    const mine = { one: illustration('one') };
    const official = new Set(['std-x']);
    const isProt = (id: string) => official.has(id);
    const incoming = [illustration('one'), illustration('std-x'), illustration('new')];

    const replace = planImport(incoming, mine, isProt, () => 'replace');
    expect(replace.replaced).toEqual(['Fixture Board']);
    expect(replace.toSave.map((s) => s.id)).toEqual(['one', 'std-x-2', 'new']); // official → keep both
    expect(replace.toSave.some((s) => s.id === 'std-x')).toBe(false);

    const skip = planImport(incoming, mine, isProt, () => 'skip');
    expect(skip.toSave.map((s) => s.id)).toEqual(['new']);
    expect(skip.skipped).toHaveLength(2);

    const both = planImport(incoming, mine, isProt, () => 'keep-both');
    expect(both.toSave.map((s) => s.id)).toEqual(['one-2', 'std-x-2', 'new']);
    expect(both.renamed).toHaveLength(2);
  });

  it('new ids are unique and carry the IC spec id', () => {
    expect(uniqueSymbolId('a', (x) => x === 'a-2')).toBe('a-3');
    const ic = generateIcSymbol({ id: 'ic-a', name: 'A', refPrefix: 'U', pins: [{ number: '1', name: 'X', side: 'left' }] });
    const c = withSymbolId(ic, 'ic-b');
    expect(c.ic?.id).toBe('ic-b');
    expect(c.pins).toEqual(ic.pins);
  });
});

describe('Standard Library loading', () => {
  const diskFetch = (base: string) => async (url: string) => {
    expect(url.startsWith(`${base}library/`)).toBe(true);
    const text = readPublic(url.slice(base.length));
    if (text === undefined) return { ok: false, status: 404, text: async () => '' };
    return { ok: true, status: 200, text: async () => text };
  };

  it('resolves library URLs under the app base path', () => {
    expect(libraryUrl('/', 'manifest.json')).toBe('/library/manifest.json');
    expect(libraryUrl('/EIM-Schematic-Lite/', 'symbols/a.symbol.json')).toBe('/EIM-Schematic-Lite/library/symbols/a.symbol.json');
  });

  it('loads the repository library on localhost and on the Pages sub-path', async () => {
    for (const base of ['/', '/EIM-Schematic-Lite/']) {
      const r = await loadOfficialLibrary(base, diskFetch(base));
      expect(r.warnings).toEqual([]);
      const list = Object.values(r.symbols);
      expect(list.length).toBeGreaterThan(0);
      expect(list.every((s) => s.official)).toBe(true);
    }
  });

  it('failures are warnings, never exceptions', async () => {
    const r1 = await loadOfficialLibrary('/', async () => {
      throw new Error('offline');
    });
    expect(r1.symbols).toEqual({});
    expect(r1.warnings[0]).toMatch(/could not be loaded/);

    const manifest = {
      format: 'schematic-lite-manifest',
      schemaVersion: 1,
      library: 'Standard Library',
      symbols: [
        { id: 'good', name: 'Good', category: 'Power', path: 'good.symbol.json' },
        { id: 'missing', name: 'Missing', category: 'Power', path: 'missing.symbol.json' },
        { id: 'evil', name: 'Evil', category: 'Power', path: 'evil.symbol.json' },
        { id: 'mismatch', name: 'Mismatch', category: 'Power', path: 'mismatch.symbol.json' },
        { id: 'trav', name: 'Trav', category: 'Power', path: '../../secret.symbol.json' },
      ],
    };
    const files: Record<string, string> = {
      '/library/manifest.json': JSON.stringify(manifest),
      '/library/good.symbol.json': symbolToFile(illustration('good')),
      '/library/evil.symbol.json': symbolToFile({ ...illustration('evil'), body: '<script>x</script>' }),
      '/library/mismatch.symbol.json': symbolToFile(illustration('other')),
    };
    const r2 = await loadOfficialLibrary('/', async (url) =>
      files[url] ? { ok: true, status: 200, text: async () => files[url] } : { ok: false, status: 404, text: async () => '' },
    );
    expect(Object.keys(r2.symbols)).toEqual(['good']);
    expect(r2.warnings).toHaveLength(4);
  });
});

describe('illustrations and SVG ids', () => {
  it('scopes ids and local references, leaving other references alone', () => {
    const out = scopeSvgIds('<linearGradient id="g"/><rect fill="url(#g)"/><use href="#g"/><use href="#other"/>', 'p-');
    expect(out).toContain('id="p-g"');
    expect(out).toContain('url(#p-g)');
    expect(out).toContain('href="#p-g"');
    expect(out).toContain('href="#other"');
    expect(scopeSvgIds('<rect/>', 'p-')).toBe('<rect/>');
  });

  it('several instances of an illustration render with one definition and no duplicate ids', () => {
    const sym = illustration();
    let doc = emptyDoc();
    for (let i = 0; i < 3; i++) doc = addComponent(doc, createComponent(doc, sym, { x: i * 100, y: 0 }), sym);
    const svg = renderScene(doc, { theme: THEMES.kicad, getSym: () => sym });
    const ids = [...svg.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(svg.match(/<use /g)).toHaveLength(3);
    // Authored colours are kept as-is in every theme.
    expect(svg).toContain('fill="#00ff00"');
    expect(svg).toContain('stop-color="#ff0000"');
  });

  it('projects embed Standard Library symbols so they open without the library', () => {
    const sym = { ...illustration('std-fixture'), official: true };
    let doc = emptyDoc();
    doc = addComponent(doc, createComponent(doc, sym, { x: 0, y: 0 }), sym);
    const text = serializeProject(doc, DEFAULT_SETTINGS, null);
    expect(text).not.toContain('"official"');
    const back = parseProject(text).doc;
    expect(back.symbols['std-fixture']).toMatchObject({ name: 'Fixture Board', representation: 'illustration' });
  });
});

describe('search', () => {
  it('matches manufacturer, product, family, representation, keywords and category', () => {
    const list = [illustration('x'), ...BUILTIN_SYMBOLS];
    for (const q of ['fixture co', 'fx-1', 'fixtures', 'illustration', 'fixture', 'other components fixture']) {
      expect(searchSymbols(q, list)[0]?.id, q).toBe('x');
    }
    expect(searchSymbols('resistor', list)[0].name).toMatch(/Resistor/);
  });

  it('name and model matches outrank descriptive keywords (Zoolark before the AD9833 module)', () => {
    const read = (p: string) => {
      const j = JSON.parse(fs.readFileSync(p, 'utf8'));
      return (j.symbol ?? j) as SymbolDef;
    };
    // AD9833 first in the list: list order must not decide.
    const list = [
      read('public/library/symbols/sensors-modules/ad9833-module-block.symbol.json'),
      read('public/library/symbols/sensors-modules/ad9833-module-board.symbol.json'),
      read('public/library/eim/instruments/zoolark.symbol.json'),
      ...BUILTIN_SYMBOLS,
    ];
    const top = (q: string) => searchSymbols(q, list)[0]?.id;
    expect(top('Zoolark')).toBe('eim-zoolark');
    expect(top('zoolark')).toBe('eim-zoolark');
    expect(top('function generator')).toBe('eim-zoolark');
    expect(top('oscilloscope')).toBe('eim-zoolark');
    expect(top('AD9833')).toMatch(/^ad9833-module-/);
    expect(top('NE555')).toBe('ne555');
    // An exact name beats a name prefix.
    const exact = { ...illustration('exact'), name: 'Fixture' };
    expect(searchSymbols('fixture', [illustration('x'), exact])[0].id).toBe('exact');
  });

  it('familiar names find the EIM instruments; schematic results keep their place', () => {
    const read = (p: string) => {
      const j = JSON.parse(fs.readFileSync(p, 'utf8'));
      return (j.symbol ?? j) as SymbolDef;
    };
    const list = [
      ...BUILTIN_SYMBOLS,
      read('public/library/eim/instruments/mego.symbol.json'),
      read('public/library/eim/instruments/vego.symbol.json'),
      read('public/library/eim/instruments/zoolark.symbol.json'),
    ];
    const ids = (q: string) => searchSymbols(q, list).map((s) => s.id);
    const finds = (q: string, id: string) => expect(ids(q), q).toContain(id);
    for (const q of ['DC voltage source', 'DC source', 'power supply', 'adjustable voltage', 'variable DC source']) finds(q, 'eim-mego');
    for (const q of ['AC voltage source', 'AC source', 'signal generator', 'function generator', 'oscilloscope', 'scope', 'sine wave', 'square wave', 'triangle wave']) finds(q, 'eim-zoolark');
    for (const q of ['multimeter', 'DMM', 'voltmeter', 'ammeter', 'ohmmeter', 'voltage meter', 'current meter', 'resistance meter']) finds(q, 'eim-vego');
    // Schematic symbols whose name is the query stay first.
    const first = (q: string) => searchSymbols(q, list)[0];
    for (const q of ['DC Voltage Source', 'Battery', 'Sine Voltage Source']) {
      const s = list.find((x) => x.name.toLowerCase() === q.toLowerCase());
      if (s) expect(first(q).id, q).toBe(s.id);
    }
    // Aliases are search data only: the symbol definitions are unchanged.
    expect(list.find((s) => s.id === 'eim-mego')!.keywords).not.toContain('DC source');
  });
});

describe('repository Standard Library files', () => {
  it('every listed file validates and matches its manifest entry', () => {
    const manifest = JSON.parse(readPublic('library/manifest.json')!);
    const { errors, entries } = checkManifest(manifest);
    expect(errors).toEqual([]);
    for (const e of entries) {
      const f = checkSymbolFile(JSON.parse(readPublic('library/' + e.path)!));
      expect(f.errors, e.path).toEqual([]);
      expect(f.symbol?.id).toBe(e.id);
    }
  });
});
