// v0.8.2: No Connect markers.
import { beforeEach, describe, expect, it } from 'vitest';
import type { ComponentInstance, SchematicDoc, SymbolDef } from '../../types';
import { resolveSymbol } from '../../library/registry';
import { parseSymbolFile } from '../../library/symbolFiles';
import { generateIcSymbol } from '../../library/custom/icGenerator';
import { localToWorld } from '../geometry/orientation';
import { hitTest, boxSelect } from '../geometry/hitTest';
import { renderScene } from '../renderer/scene';
import { THEMES } from '../renderer/themes';
import { buildExportSvg } from '../../export/exporters';
import { parseProject, serializeProject } from '../../persistence/serialize';
import { DEFAULT_SETTINGS, useEditor } from '../../store/editorStore';
import {
  addComponent,
  allIds,
  commitWirePath,
  createComponent,
  deleteItems,
  dragItems,
  emptyDoc,
  extractClipboard,
  mirrorItems,
  pasteClipboard,
  rotateItems,
  scaleComponents,
  translateItems,
} from './docOps';
import { NC_COLOR, noConnectPos, pinAttached, pruneNoConnects, toggleNoConnect } from './noConnect';

const RAW = Object.fromEntries(
  Object.entries(import.meta.glob('/public/library/**/*.json', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).map(
    ([k, v]) => [k.replace(/^\/public\/library\//, ''), v],
  ),
);
const PICO = parseSymbolFile(RAW['eim/development-boards/stepico-board.symbol.json']);
const IC = generateIcSymbol({ id: 'custom:test-ic', name: 'Test IC', refPrefix: 'U', pins: [
  { id: 'p1', name: 'VCC', number: '1', side: 'left' },
  { id: 'p2', name: 'NC', number: '2', side: 'left' },
  { id: 'p3', name: 'OUT', number: '3', side: 'right' },
  { id: 'p4', name: 'GND', number: '4', side: 'right' },
] });
const CUSTOM: SymbolDef = {
  ...resolveSymbol('resistor_us'),
  id: 'custom:two-pin',
  name: 'Custom two-pin',
  kind: 'svg',
  pins: [
    { id: 'a', x: -20, y: 0 },
    { id: 'b', x: 20, y: 0 },
  ],
} as SymbolDef;
const EXTRA: Record<string, SymbolDef> = { [PICO.id]: PICO, [IC.id]: IC, [CUSTOM.id]: CUSTOM };
const getSym = (id: string) => resolveSymbol(id, EXTRA);

function place(doc: SchematicDoc, symbolId: string, at = { x: 0, y: 0 }, o: Partial<ComponentInstance> = {}) {
  const sym = getSym(symbolId);
  const c = { ...createComponent(doc, sym, at), ...o };
  return { doc: addComponent(doc, c, sym), c };
}
const pinPos = (doc: SchematicDoc, compId: string, pin: string) => {
  const c = doc.components.find((x) => x.id === compId)!;
  return localToWorld(getSym(c.symbolId).pins.find((p) => p.id === pin)!, c);
};
const marker = (doc: SchematicDoc) => doc.noConnects![0];
const markedPos = (doc: SchematicDoc) => noConnectPos(doc, marker(doc), getSym)!;

describe('No Connect: toggle with X', () => {
  it('places a marker exactly on the pin under the pointer, and X again removes it', () => {
    const { doc, c } = place(emptyDoc(), 'resistor_us');
    const pin = getSym('resistor_us').pins[0];
    const at = localToWorld(pin, c);
    const r = toggleNoConnect(doc, { x: at.x + 1, y: at.y - 1 }, 5, getSym);
    expect(r.outcome).toBe('added');
    const d1 = r.doc!;
    expect(d1.noConnects).toEqual([{ id: expect.any(String), component: c.id, pin: pin.id }]);
    expect(markedPos(d1)).toEqual(at);
    const r2 = toggleNoConnect(d1, at, 5, getSym);
    expect(r2.outcome).toBe('removed');
    expect(r2.doc!.noConnects).toEqual([]);
  });

  it('does nothing away from pins, and never duplicates a marker', () => {
    const { doc, c } = place(emptyDoc(), 'resistor_us');
    expect(toggleNoConnect(doc, { x: 500, y: 500 }, 5, getSym).outcome).toBe('none');
    const at = pinPos(doc, c.id, getSym('resistor_us').pins[0].id);
    const d1 = toggleNoConnect(doc, at, 5, getSym).doc!;
    // A second marker on the same pin is impossible through X (it toggles) and is pruned if forced.
    const forced = { ...d1, noConnects: [...d1.noConnects!, { ...marker(d1), id: 'dup' }] };
    expect(pruneNoConnects(forced, getSym).noConnects).toHaveLength(1);
  });

  it('refuses a connected pin and never removes or changes wires', () => {
    const { doc, c } = place(emptyDoc(), 'resistor_us');
    const at = pinPos(doc, c.id, getSym('resistor_us').pins[0].id);
    const wired = commitWirePath(doc, [at, { x: at.x - 40, y: at.y }]).doc;
    const r = toggleNoConnect(wired, at, 5, getSym);
    expect(r.outcome).toBe('connected');
    expect(r.doc).toBeNull();
    // Pin-to-pin and labels count as connected too.
    expect(pinAttached({ ...doc, texts: [{ id: 't', kind: 'label', x: at.x, y: at.y, text: 'N', size: 10, rotation: 0 }] }, c.id, at, getSym)).toBe(true);
    // Marking the other (free) pin leaves the wire as it was.
    const other = pinPos(doc, c.id, getSym('resistor_us').pins[1].id);
    const d = toggleNoConnect(wired, other, 5, getSym).doc!;
    expect(d.wires).toBe(wired.wires);
  });

  it('works on built-in symbols, generic ICs, development boards and custom symbols', () => {
    for (const [id, pin] of [['opamp', '3'], [IC.id, 'p2'], [PICO.id, 'pin-5'], [CUSTOM.id, 'b']] as const) {
      const { doc, c } = place(emptyDoc(), id, { x: 100, y: 100 });
      const at = pinPos(doc, c.id, pin);
      const r = toggleNoConnect(doc, at, 3, getSym);
      expect(r.outcome, id).toBe('added');
      expect(marker(r.doc!).pin, id).toBe(pin);
      expect(markedPos(r.doc!), id).toEqual(at);
    }
  });
});

describe('No Connect: follows its component', () => {
  const marked = () => {
    const { doc, c } = place(emptyDoc(), PICO.id, { x: 0, y: 0 });
    const d = toggleNoConnect(doc, pinPos(doc, c.id, 'pin-7'), 3, getSym).doc!;
    return { doc: d, c };
  };
  const ids = (c: ComponentInstance) => new Set([c.id]);

  it('move (M and G), rotate, mirror and resize keep it on the pin', () => {
    const { doc, c } = marked();
    const cases: [string, SchematicDoc][] = [
      ['translate', translateItems(doc, ids(c), { x: 30, y: -20 })],
      ['drag', dragItems(doc, ids(c), { x: 40, y: 10 }, getSym)],
      ['rotate', rotateItems(doc, ids(c), { x: 0, y: 0 })],
      ['rotate twice', rotateItems(rotateItems(doc, ids(c), { x: 0, y: 0 }), ids(c), { x: 0, y: 0 })],
      ['mirror x', mirrorItems(doc, ids(c), { x: 0, y: 0 }, 'x')],
      ['mirror y', mirrorItems(doc, ids(c), { x: 0, y: 0 }, 'y')],
      ['resize', scaleComponents(doc, [c.id], 1.5, getSym)],
    ];
    for (const [name, d] of cases) {
      expect(d.noConnects, name).toEqual(doc.noConnects);
      expect(markedPos(d), name).toEqual(pinPos(d, c.id, 'pin-7'));
    }
  });

  it('deleting the component removes its markers; a marker can also be deleted on its own', () => {
    const { doc, c } = marked();
    expect(allIds(doc)).toContain(marker(doc).id);
    expect(deleteItems(doc, [c.id]).noConnects).toEqual([]);
    const onlyMarker = deleteItems(doc, [marker(doc).id]);
    expect(onlyMarker.noConnects).toEqual([]);
    expect(onlyMarker.components).toHaveLength(1);
  });

  it('copy / paste and duplicate carry the markers to the new component', () => {
    const { doc, c } = marked();
    const clip = extractClipboard(doc, new Set([c.id]));
    const pasted = pasteClipboard(doc, clip, { x: 200, y: 0 }, getSym);
    const copy = pasted.doc.components[1];
    expect(pasted.doc.noConnects).toHaveLength(2);
    const m2 = pasted.doc.noConnects![1];
    expect(m2).toMatchObject({ component: copy.id, pin: 'pin-7' });
    expect(m2.id).not.toBe(marker(doc).id);
    expect(noConnectPos(pasted.doc, m2, getSym)).toEqual(pinPos(pasted.doc, copy.id, 'pin-7'));
    // Pasting into another drawing keeps the attachment too.
    const other = pasteClipboard(emptyDoc(), clip, { x: 0, y: 0 }, getSym).doc;
    expect(other.noConnects![0].component).toBe(other.components[0].id);
  });

  it('a removed pin (edited IC) or a vanished component drops the marker; an unresolved symbol keeps it', () => {
    const { doc, c } = place(emptyDoc(), IC.id);
    const d = toggleNoConnect(doc, pinPos(doc, c.id, 'p2'), 3, getSym).doc!;
    const fewerPins = { ...IC, pins: IC.pins.filter((p) => p.id !== 'p2') };
    expect(pruneNoConnects(d, (id) => (id === IC.id ? fewerPins : getSym(id))).noConnects).toEqual([]);
    expect(pruneNoConnects({ ...d, components: [] }, getSym).noConnects).toEqual([]);
    expect(pruneNoConnects(d, (id) => resolveSymbol(id)).noConnects).toHaveLength(1);
    expect(pruneNoConnects(d, getSym)).toBe(d);
  });
});

describe('No Connect: wires, undo and redo (store)', () => {
  beforeEach(() => useEditor.setState({ officialLibrary: {}, customLibrary: { ...EXTRA } }));

  it('connecting a wire to a marked pin removes the marker in the same undo step', () => {
    const s = () => useEditor.getState();
    const { doc, c } = place(emptyDoc(), 'resistor_us');
    s().loadDocument(doc);
    const at = pinPos(doc, c.id, getSym('resistor_us').pins[0].id);
    s().commit(toggleNoConnect(s().doc, at, 5, getSym).doc!);
    expect(s().doc.noConnects).toHaveLength(1);
    s().commit(commitWirePath(s().doc, [{ x: at.x - 40, y: at.y }, at]).doc);
    expect(s().doc.noConnects).toEqual([]);
    expect(s().doc.wires).toHaveLength(1);
    s().undo();
    expect(s().doc.noConnects).toHaveLength(1);
    expect(s().doc.wires).toHaveLength(0);
    s().redo();
    expect(s().doc.noConnects).toEqual([]);
    expect(s().doc.wires).toHaveLength(1);
    s().undo();
    s().undo();
    expect(s().doc.noConnects ?? []).toEqual([]);
  });

  it('moving a marked component onto a wire end also removes the marker in that step', () => {
    const s = () => useEditor.getState();
    let { doc, c } = place(emptyDoc(), 'resistor_us');
    const at = pinPos(doc, c.id, getSym('resistor_us').pins[0].id);
    doc = commitWirePath(doc, [{ x: at.x - 100, y: at.y + 40 }, { x: at.x - 40, y: at.y + 40 }]).doc;
    s().loadDocument(toggleNoConnect(doc, at, 5, getSym).doc!);
    s().commit(translateItems(s().doc, new Set([c.id]), { x: -40, y: 40 }));
    expect(s().doc.noConnects).toEqual([]);
    expect(s().doc.wires).toHaveLength(1);
    s().undo();
    expect(s().doc.noConnects).toHaveLength(1);
  });
});

describe('No Connect: hit-testing, files and export', () => {
  const withMarker = () => {
    const { doc, c } = place(emptyDoc(), 'resistor_us', { x: 100, y: 50 });
    const at = pinPos(doc, c.id, getSym('resistor_us').pins[1].id);
    return { doc: toggleNoConnect(doc, at, 5, getSym).doc!, at, c };
  };

  it('can be hovered / picked and box-selected', () => {
    const { doc, at } = withMarker();
    expect(hitTest(doc, { x: at.x + 1, y: at.y }, 3, getSym)).toEqual({ type: 'noconnect', id: marker(doc).id });
    expect(boxSelect(doc, { x: at.x - 10, y: at.y - 10, w: 20, h: 20 }, false, getSym)).toContain(marker(doc).id);
  });

  it('survives save and reopen; older files without markers still open; bad markers are dropped', () => {
    const { doc, c } = withMarker();
    const again = parseProject(serializeProject(doc, DEFAULT_SETTINGS, null)).doc;
    expect(again.noConnects).toEqual(doc.noConnects);
    const plain = serializeProject(place(emptyDoc(), 'resistor_us').doc, DEFAULT_SETTINGS, null);
    expect(plain).not.toContain('noConnects');
    expect(parseProject(plain).doc.noConnects).toBeUndefined();
    const raw = JSON.parse(serializeProject(doc, DEFAULT_SETTINGS, null));
    raw.noConnects.push({ id: 'n-x', component: 'nope', pin: '1' }, { id: 'n-y', component: c.id, pin: marker(doc).pin }, 'junk');
    expect(parseProject(JSON.stringify(raw)).doc.noConnects).toEqual(doc.noConnects);
  });

  it('is drawn as a blue cross centred on the pin, in the editor and in PNG / SVG export', () => {
    const { doc, at } = withMarker();
    const d = `M${at.x - 4} ${at.y - 4}L${at.x + 4} ${at.y + 4}M${at.x + 4} ${at.y - 4}L${at.x - 4} ${at.y + 4}`;
    const scene = renderScene(doc, { theme: THEMES.kicad, getSym });
    expect(scene).toContain(`stroke="${NC_COLOR}"`);
    expect(scene).toContain(d);
    const svg = buildExportSvg(doc, { theme: THEMES.monochrome, getSym, background: 'white', padding: 10, includeRefImage: false, refImage: null })!.svg;
    expect(svg).toContain(d);
    // Not a text character.
    expect(svg).not.toMatch(/<text[^>]*>[xX×]<\/text>/);
  });

  it('is graphics only: it never changes junction dots or wire splitting', () => {
    const { doc } = withMarker();
    const without = { ...doc, noConnects: [] };
    const strip = (s: string) => s.replace(/<g stroke="#2f5bd3"[^]*?<\/g>/, '');
    expect(strip(renderScene(doc, { theme: THEMES.monochrome, getSym }))).toBe(renderScene(without, { theme: THEMES.monochrome, getSym }));
  });
});
