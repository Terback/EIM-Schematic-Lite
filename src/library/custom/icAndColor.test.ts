import { describe, expect, it } from 'vitest';
import type { IcPinSpec, Point, Rect, SchematicDoc, SymbolDef } from '../../types';
import { generateIcSymbol, icSpecFromSymbol, parseBulkPins } from './icGenerator';
import { resolveSymbol } from '../registry';
import { pinWorldPositions, textRect } from '../../editor/geometry/bounds';
import { danglingEnds } from '../../editor/geometry/junctions';
import { samePoint } from '../../editor/geometry/snap';
import {
  addComponent,
  commitWirePath,
  createComponent,
  emptyDoc,
  extractClipboard,
  mirrorItems,
  pasteClipboard,
  rotateItems,
  swapSymbol,
  updateComponent,
} from '../../editor/tools/docOps';
import { renderScene } from '../../editor/renderer/scene';
import { THEMES } from '../../editor/renderer/themes';
import { parseProject, serializeProject } from '../../persistence/serialize';
import { buildExportSvg } from '../../export/exporters';
import { DEFAULT_SETTINGS } from '../../store/editorStore';

const P = (x: number, y: number): Point => ({ x, y });
const pins = (n: number, side: IcPinSpec['side'], start = 1): IcPinSpec[] =>
  Array.from({ length: n }, (_, i) => ({ number: String(start + i), name: `GPIO${start + i}`, side }));
const ic = (p: IcPinSpec[], id = 'ic_t') => generateIcSymbol({ id, name: 'Test', refPrefix: 'U', pins: p });
const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function textRects(sym: SymbolDef): Rect[] {
  return (sym.texts ?? []).map((t) => textRect(t.x, t.y, t.text, t.size, t.anchor, t.vertical ? -90 : 0));
}

describe('IC generator', () => {
  it('supports common pin counts with on-grid pins and no overlapping text', () => {
    for (const n of [8, 16, 28, 40, 64]) {
      const half = n / 2;
      const quarter = Math.floor(n / 4);
      const layouts = [
        [...pins(half, 'left'), ...pins(half, 'right', half + 1)],
        [...pins(quarter, 'left'), ...pins(quarter, 'right', 100), ...pins(quarter, 'top', 200), ...pins(n - 3 * quarter, 'bottom', 300)],
      ];
      for (const layout of layouts) {
        const sym = ic(layout);
        expect(sym.pins).toHaveLength(n);
        for (const p of sym.pins) {
          expect(Math.abs(p.x % 10)).toBe(0);
          expect(Math.abs(p.y % 10)).toBe(0);
        }
        const rs = textRects(sym);
        for (let i = 0; i < rs.length; i++) {
          for (let j = i + 1; j < rs.length; j++) {
            expect(overlaps(rs[i], rs[j]), `${n} pins: "${sym.texts![i].text}" vs "${sym.texts![j].text}"`).toBe(false);
          }
        }
        expect(new Set(sym.pins.map((p) => p.id)).size).toBe(n);
      }
    }
  });

  it('grows taller with more side pins and wider with more top pins / longer names', () => {
    const h = (s: SymbolDef) => s.bounds.h;
    const w = (s: SymbolDef) => s.bounds.w;
    expect(h(ic(pins(20, 'left')))).toBeGreaterThan(h(ic(pins(4, 'left'))));
    expect(w(ic([...pins(2, 'left'), ...pins(12, 'top', 10)]))).toBeGreaterThan(w(ic([...pins(2, 'left'), ...pins(2, 'top', 10)])));
    const long = ic([{ number: '1', name: 'A_VERY_LONG_PIN_NAME', side: 'left' }, { number: '2', name: 'X', side: 'right' }]);
    const short = ic([{ number: '1', name: 'A', side: 'left' }, { number: '2', name: 'X', side: 'right' }]);
    expect(w(long)).toBeGreaterThan(w(short));
  });

  it('keeps pin ids stable and unique (duplicate numbers allowed)', () => {
    const sym = ic([
      { id: 'pA', number: '1', name: 'A', side: 'left' },
      { number: '1', name: 'B', side: 'left' },
      { number: '', name: 'C', side: 'right' },
    ]);
    expect(sym.pins[0].id).toBe('pA');
    expect(new Set(sym.pins.map((p) => p.id)).size).toBe(3);
    expect(sym.ic?.pins.map((p) => p.id)).toEqual(sym.pins.map((p) => p.id));
  });

  it('parses bulk pin lists', () => {
    const r = parseBulkPins('1,3V3\n2,EN\n\n3;GPIO0\n4\tGND\nLED', 'right', []);
    expect(r).toEqual([
      { number: '1', name: '3V3', side: 'right' },
      { number: '2', name: 'EN', side: 'right' },
      { number: '3', name: 'GPIO0', side: 'right' },
      { number: '4', name: 'GND', side: 'right' },
      { number: '5', name: 'LED', side: 'right' },
    ]);
    expect(parseBulkPins('X', 'left', [{ number: '9' }])[0].number).toBe('10');
  });

  it('reconstructs an editable spec from an IC saved by an older version', () => {
    const modern = ic([...pins(3, 'left'), ...pins(2, 'right', 4), ...pins(1, 'top', 6), ...pins(1, 'bottom', 7)]);
    const legacy: SymbolDef = { ...modern, ic: undefined };
    const spec = icSpecFromSymbol(legacy);
    expect(spec.pins.map((p) => `${p.side}:${p.number}`)).toEqual(['left:1', 'left:2', 'left:3', 'right:4', 'right:5', 'top:6', 'bottom:7']);
    // Regenerating from it yields the same pin geometry.
    expect(generateIcSymbol(spec).pins).toEqual(modern.pins);
  });

  it('built-in Generic IC and NE555 are editable', () => {
    expect(icSpecFromSymbol(resolveSymbol('ic_generic')).pins).toHaveLength(8);
    expect(icSpecFromSymbol(resolveSymbol('ne555')).pins.map((p) => p.name)).toContain('TRIG');
  });
});

describe('editing a placed IC', () => {
  function placed() {
    const sym = ic([
      { id: 'a', number: '1', name: 'EN', side: 'left' },
      { id: 'b', number: '2', name: 'IO0', side: 'left' },
      { id: 'c', number: '3', name: 'TX', side: 'right' },
    ]);
    const getSym = (id: string, doc?: SchematicDoc) => resolveSymbol(id, doc?.symbols);
    let doc = emptyDoc();
    const c = { ...createComponent(doc, sym, P(100, 100)), rotation: 90 as const };
    doc = addComponent(doc, c, sym);
    const pos = (d: SchematicDoc, pinId: string) => {
      const comp = d.components[0];
      const s = getSym(comp.symbolId, d);
      return pinWorldPositions(comp, s)[s.pins.findIndex((p) => p.id === pinId)];
    };
    // One wire on each pin, leaving in the pin's direction (rotated 90°: left pins point down).
    for (const id of ['a', 'b', 'c']) {
      const p = pos(doc, id);
      const out = id === 'c' ? P(p.x, p.y - 40) : P(p.x, p.y + 40);
      doc = commitWirePath(doc, [p, out]).doc;
    }
    return { doc, c, sym, getSym: (id: string) => getSym(id, doc), pos };
  }

  it('renaming pins keeps everything attached and in place', () => {
    const { doc, c, sym, getSym, pos } = placed();
    const spec = icSpecFromSymbol(sym);
    const next = generateIcSymbol({ ...spec, id: 'ic_new', pins: spec.pins.map((p) => ({ ...p, name: p.name.toLowerCase() })) });
    const out = swapSymbol(doc, [c.id], next, getSym);
    expect(out.components[0]).toMatchObject({ x: 100, y: 100, rotation: 90, symbolId: 'ic_new' });
    expect(out.wires).toEqual(doc.wires);
    expect(Object.keys(out.symbols)).toEqual(['ic_new']); // old embedded copy pruned
    for (const id of ['a', 'b', 'c']) expect(out.wires.some((w) => samePoint(w.a, pos(out, id)))).toBe(true);
  });

  it('adding a pin moves attached wires with their pins and keeps them orthogonal', () => {
    const { doc, c, sym, getSym, pos } = placed();
    const spec = icSpecFromSymbol(sym);
    const next = generateIcSymbol({ ...spec, id: 'ic_new', pins: [{ id: 'z', number: '0', name: 'NEW', side: 'left' }, ...spec.pins] });
    const out = swapSymbol(doc, [c.id], next, getSym);
    for (const id of ['a', 'b', 'c']) {
      const p = pos(out, id);
      expect(out.wires.some((w) => samePoint(w.a, p) || samePoint(w.b, p)), `pin ${id}`).toBe(true);
    }
    expect(out.wires.every((w) => w.a.x === w.b.x || w.a.y === w.b.y)).toBe(true);
    expect(danglingEnds(out, (id) => resolveSymbol(id, out.symbols)).length).toBe(3); // only the far ends
  });

  it('deleting a connected pin leaves its wire as a detached end', () => {
    const { doc, c, sym, getSym } = placed();
    const spec = icSpecFromSymbol(sym);
    const next = generateIcSymbol({ ...spec, id: 'ic_new', pins: spec.pins.filter((p) => p.id !== 'c') });
    const out = swapSymbol(doc, [c.id], next, getSym);
    expect(out.wires).toHaveLength(3); // nothing deleted
    expect(danglingEnds(out, (id) => resolveSymbol(id, out.symbols)).length).toBe(4);
  });

  it('custom pin geometry survives save/load and export', () => {
    const { doc, sym } = placed();
    const back = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(back.symbols[sym.id].ic?.pins.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(back.symbols[sym.id].pins).toEqual(sym.pins);
    const svg = buildExportSvg(back, {
      theme: THEMES.monochrome,
      getSym: (id) => resolveSymbol(id, back.symbols),
      background: 'white',
      padding: 10,
      includeRefImage: false,
      refImage: null,
    })!.svg;
    expect(svg).toContain('IO0');
  });
});

describe('LED colour', () => {
  const led = resolveSymbol('led');
  const getSym = (id: string) => resolveSymbol(id);
  function withLed(color?: string) {
    let doc = emptyDoc();
    const c = { ...createComponent(doc, led, P(0, 0)), ...(color ? { color } : {}) };
    doc = addComponent(doc, c, led);
    return { doc, c };
  }
  const render = (doc: SchematicDoc, theme = THEMES.monochrome) => renderScene(doc, { theme, getSym });

  it('LEDs without a colour render exactly as before', () => {
    const svg = render(withLed().doc);
    expect(svg).toContain(`<g id="sym-led" `);
    expect(svg).not.toContain('sym-led__');
    expect(svg).toContain(led.body);
  });

  it('a coloured LED fills its triangle and arrows but keeps the outline', () => {
    const svg = render(withLed('#e53935').doc);
    expect(svg).toContain('id="sym-led__e53935"');
    expect(svg).toContain('href="#sym-led__e53935"');
    expect(svg).toMatch(/<polygon [^>]*fill="#e53935"/);
    expect(svg).toContain('stroke="#e53935"');
    // Dark colours need no extra edge; the triangle outline stays currentColor via the group.
    expect(svg).toContain('stroke="none"');
  });

  it('white LEDs get a dark edge on their arrows', () => {
    const svg = render(withLed('#ffffff').doc);
    expect(svg).toContain('<g stroke="currentColor" stroke-width="3">');
  });

  it('each instance has its own colour; colours survive transforms, copy/paste and save/load', () => {
    let { doc, c } = withLed('#43a047');
    const c2 = createComponent(doc, led, P(100, 0));
    doc = addComponent(doc, { ...c2, color: '#1e88e5' }, led);
    doc = rotateItems(doc, new Set([c.id]), P(0, 0));
    doc = mirrorItems(doc, new Set([c.id]), P(0, 0), 'x');
    const pasted = pasteClipboard(doc, extractClipboard(doc, new Set([c.id])), P(0, 50), getSym).doc;
    expect(pasted.components.map((x) => x.color)).toEqual(['#43a047', '#1e88e5', '#43a047']);
    const back = parseProject(serializeProject(pasted, DEFAULT_SETTINGS, null)).doc;
    expect(back.components.map((x) => x.color)).toEqual(['#43a047', '#1e88e5', '#43a047']);
    const svg = render(back);
    expect(svg).toContain('sym-led__43a047');
    expect(svg).toContain('sym-led__1e88e5');
  });

  it('explicit colours are kept across themes and in exports', () => {
    const { doc } = withLed('#fb8c00');
    for (const t of Object.values(THEMES)) expect(render(doc, t)).toContain('fill="#fb8c00"');
    const svg = buildExportSvg(doc, { theme: THEMES.kicad, getSym, background: 'white', padding: 10, includeRefImage: false, refImage: null })!.svg;
    expect(svg).toContain('fill="#fb8c00"');
  });

  it('clearing the colour restores the monochrome look; bad colours are ignored on load', () => {
    const { doc, c } = withLed('#8e24aa');
    expect(render(updateComponent(doc, c.id, { color: undefined }))).not.toContain('sym-led__');
    const raw = JSON.parse(serializeProject(doc, DEFAULT_SETTINGS, null));
    raw.components[0].color = 'red"/><script>';
    expect(parseProject(JSON.stringify(raw)).doc.components[0].color).toBeUndefined();
  });
});

describe('settings compatibility', () => {
  it('older projects get default grid style and opacity', () => {
    const raw = JSON.parse(serializeProject(emptyDoc(), DEFAULT_SETTINGS, null));
    raw.settings = { theme: 'kicad', gridSize: 10, gridVisible: false, snap: true };
    const s = parseProject(JSON.stringify(raw)).settings;
    expect(s).toEqual({ theme: 'kicad', gridSize: 10, gridVisible: false, snap: true, gridStyle: 'dots', gridOpacity: 1 });
  });
  it('grid settings round-trip', () => {
    const settings = { ...DEFAULT_SETTINGS, gridSize: 25, gridStyle: 'lines' as const, gridOpacity: 0.5, snap: false };
    expect(parseProject(serializeProject(emptyDoc(), settings, null)).settings).toEqual(settings);
  });
});
