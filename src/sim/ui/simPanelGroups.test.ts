// V2.2.1: Simulation panel controls grouped by circuit. A document holding a schematic and a
// breadboard build (the Example Library opens both) shows one collapsible group per view, with
// ownership from the geometric view split (never from names) and no "· schematic" / "· breadboard"
// suffixes; a single-view document keeps one plain list. Controls act only on their own part:
// the two circuits are never synchronised.
import '../../persistence/serialize';
import { createElement } from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseProject } from '../../persistence/serialize';
import { useEditor } from '../../store/editorStore';
import type { SchematicDoc } from '../../types';
import { controlGroups, docViews, hasBothViews, simRows } from './controlGroups';
import { SimPanel } from './SimPanel';
import { startSim, stopSim, useSim } from './simStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// jsdom has no active pointers: the button's pointer capture is a no-op here.
Element.prototype.setPointerCapture = () => {};

const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');
const load = (file: string): SchematicDoc => parseProject(fs.readFileSync(`examples/v2/${file}.schematic.json`, 'utf8')).doc;

const DUAL = 'library/push-button-toggle'; // S1 + MEGO in each view
const DUAL_INSTR = 'library/lm358-inverting-amplifier'; // MEGO + VEGO + Zoolark in each view
const BUILD_ONLY = '50-push-button-toggle-breadboard';
const SCHEM_ONLY = '07-switches';

const getSymFor = (doc: SchematicDoc) => {
  useEditor.getState().loadDocument(doc);
  return useEditor.getState().getSym;
};

describe('controlGroups (pure)', () => {
  it('a combined document gives a Schematic group then a Breadboard group, by geometric view', () => {
    for (const file of [DUAL, DUAL_INSTR]) {
      const doc = load(file);
      const gs = getSymFor(doc);
      const v = docViews(doc, gs);
      expect(hasBothViews(v)).toBe(true);
      const groups = controlGroups(doc, gs);
      expect(groups.map((g) => g.view)).toEqual(['schematic', 'breadboard']);
      for (const g of groups) {
        const ids = [...g.instruments, ...g.controls].map((r) => r.c.id);
        expect(ids.length).toBeGreaterThan(0);
        // Ownership from the view split, not from ids or names (the Example Library's prefixes agree).
        for (const id of ids) expect(g.view === 'breadboard' ? v.breadboard.has(id) : v.schematic.has(id)).toBe(true);
        for (const id of ids) expect(id.startsWith(g.view === 'breadboard' ? 'bb:' : 's:')).toBe(true);
        for (const r of [...g.instruments, ...g.controls]) expect(r.name).not.toMatch(/·/);
      }
      // Every interactive row appears exactly once.
      const all = simRows(doc, gs);
      expect(groups.flatMap((g) => [...g.instruments, ...g.controls]).length).toBe(all.instruments.length + all.controls.length);
    }
  });

  it('single-view documents (build only, schematic only) give one plain group', () => {
    for (const file of [BUILD_ONLY, SCHEM_ONLY, '45-three-led-sequencer-schematic']) {
      const doc = load(file);
      const gs = getSymFor(doc);
      const groups = controlGroups(doc, gs);
      expect(groups.length).toBeLessThanOrEqual(1);
      for (const g of groups) expect(g.view).toBeNull();
    }
    expect(controlGroups(load(SCHEM_ONLY), getSymFor(load(SCHEM_ONLY)))[0].controls.length).toBeGreaterThan(1);
  });

  it('a group without rows is left out; a document without controls has no groups', () => {
    const doc = load(DUAL);
    const gs = getSymFor(doc);
    const noBuildControls = { ...doc, components: doc.components.filter((c) => !(c.id.startsWith('bb:') && /^(S|PS)\d/.test(c.ref))) };
    const g = controlGroups(noBuildControls, getSymFor(noBuildControls));
    expect(g.map((x) => x.view)).toEqual(['schematic']);
    const none = { ...doc, components: doc.components.filter((c) => !/^(S|PS)\d/.test(c.ref)) };
    expect(controlGroups(none, gs)).toEqual([]);
  });
});

describe('Simulation panel with grouped controls', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => stopSim());
    act(() => root.unmount());
    host.remove();
  });

  const open = async (file: string) => {
    const doc = load(file);
    act(() => useEditor.getState().loadDocument(doc));
    await act(async () => {
      startSim();
      await new Promise((r) => setTimeout(r, 0));
    });
    act(() => root.render(createElement(SimPanel)));
    return doc;
  };
  const groups = () => [...host.querySelectorAll<HTMLElement>('[data-testid=sim-group]')];
  const parts = (el: Element) => [...el.querySelectorAll<HTMLElement>('[data-testid=sim-control], [data-testid=inst-control]')].map((r) => r.dataset.part!);
  const click = (el: Element) => act(() => (el as HTMLElement).click());

  it('dual view: two labelled collapsible groups, no suffixes, each with its own power supply and controls', async () => {
    await open(DUAL);
    const [s, b] = groups();
    expect(groups().map((g) => g.dataset.view)).toEqual(['schematic', 'breadboard']);
    expect(s.querySelector('[data-testid=sim-group-toggle]')!.textContent).toContain('Schematic');
    expect(b.querySelector('[data-testid=sim-group-toggle]')!.textContent).toContain('Breadboard');
    for (const g of [s, b]) {
      expect(parts(g)).toContain('S1');
      expect(parts(g)).toContain('PS1');
      expect(g.querySelector('[data-model=mego]')).not.toBeNull();
      expect(g.textContent).not.toMatch(/· (schematic|breadboard)/);
    }
    // Long names never push the controls: the name cell has a fixed width, truncates and keeps a tooltip.
    for (const n of host.querySelectorAll<HTMLElement>('[data-testid=sim-control] > span:first-child')) {
      expect(n.className).toMatch(/\bw-12\b/);
      expect(n.className).toMatch(/\btruncate\b/);
      expect(n.title).toBe(n.textContent);
    }
    for (const r of host.querySelectorAll('[data-testid=sim-control]')) expect(r.className).toMatch(/\bflex-wrap\b/);
  });

  it('collapsing one group hides only its rows', async () => {
    await open(DUAL);
    const toggle = (view: string) => host.querySelector(`[data-view=${view}] [data-testid=sim-group-toggle]`)!;
    expect(toggle('schematic').getAttribute('aria-expanded')).toBe('true');
    click(toggle('schematic'));
    expect(toggle('schematic').getAttribute('aria-expanded')).toBe('false');
    expect(parts(host.querySelector('[data-view=schematic]')!)).toEqual([]);
    expect(parts(host.querySelector('[data-view=breadboard]')!)).toContain('S1');
    click(toggle('schematic'));
    expect(parts(host.querySelector('[data-view=schematic]')!)).toContain('S1');
  });

  it('the two circuits stay independent: a button press and a power toggle act on one part only', async () => {
    const doc = await open(DUAL);
    const bbS1 = doc.components.find((c) => c.id.startsWith('bb:') && c.ref === 'S1')!;
    const btn = host.querySelector<HTMLElement>('[data-view=breadboard] [data-part=S1] [data-testid=button-press]')!;
    act(() => btn.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect([...useSim.getState().pressed]).toEqual([bbS1.id]); // momentary, this part only
    expect(host.querySelector('[data-view=schematic] [data-part=S1] [data-testid=button-press]')!.textContent).toBe('Hold to press');
    act(() => btn.dispatchEvent(new Event('pointerup', { bubbles: true })));
    expect(useSim.getState().pressed.size).toBe(0);
    const before = useEditor.getState().doc;
    click(host.querySelector('[data-view=schematic] [data-testid=mego-power]')!);
    const off = [...useSim.getState().off];
    expect(off).toHaveLength(1);
    expect(off[0].startsWith('s:')).toBe(true);
    expect(useEditor.getState().doc).toBe(before); // power is runtime only
  });

  it('dual view with instruments: each group lists its own instruments, the same set in both', async () => {
    await open(DUAL_INSTR);
    const [s, b] = groups();
    const models = (g: Element) => [...g.querySelectorAll<HTMLElement>('[data-testid=inst-control]')].map((r) => r.dataset.model).sort();
    expect(models(s)).toEqual(['mego', 'vego', 'zoolark']);
    expect(models(b)).toEqual(models(s));
  });

  it('single view: one plain list with Instruments / Controls headings and no group toggle', async () => {
    await open(BUILD_ONLY);
    expect(groups().map((g) => g.dataset.view)).toEqual(['all']);
    expect(host.querySelector('[data-testid=sim-group-toggle]')).toBeNull();
    expect(host.textContent).toContain('Instruments');
    expect(host.textContent).toContain('Controls');
    expect(parts(host)).toContain('S1');
  });

  it('single view, schematic only: every switch is listed once', async () => {
    const doc = await open(SCHEM_ONLY);
    const gs = useEditor.getState().getSym;
    expect(groups().map((g) => g.dataset.view)).toEqual(['all']);
    expect(parts(host).sort()).toEqual(simRows(doc, gs).controls.map((r) => r.name).concat(simRows(doc, gs).instruments.map((r) => r.name)).sort());
  });
});
