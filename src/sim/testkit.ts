// Test helper (V2): build circuits from a netlist description. Parts are placed apart on a row;
// nets are made with net labels at the pins (rule R7), so tests describe topology only.
// Not imported by the app.

import type { ComponentInstance, Point, SchematicDoc, SymbolDef } from '../types';
import { BUILTIN_BY_ID } from '../library/builtin/symbols';
import { resolveSymbol } from '../library/registry';
import { addComponent, createComponent, emptyDoc } from '../editor/tools/docOps';
import { componentOrientation } from '../editor/geometry/bounds';
import { instancePins } from '../editor/geometry/leads';
import { localToWorld } from '../editor/geometry/orientation';

/** Library symbols that are not built in (official instruments, loaded by a test). */
const EXTRA: Record<string, SymbolDef> = {};
export function registerSymbols(...list: SymbolDef[]) {
  for (const s of list) EXTRA[s.id] = s;
}
const symOf = (id: string) => EXTRA[id] ?? BUILTIN_BY_ID[id];
export const getSym = (id: string) => EXTRA[id] ?? resolveSymbol(id);

export class CircuitBuilder {
  doc: SchematicDoc = emptyDoc();
  private n = 0;
  private labels = 0;
  readonly parts: Record<string, ComponentInstance> = {};

  /** Place a built-in part with reference `ref` and `value`. */
  part(symbolId: string, ref: string, value: string, patch: Partial<ComponentInstance> = {}): this {
    const sym = symOf(symbolId);
    if (!sym) throw new Error(`no symbol ${symbolId}`);
    const at: Point = { x: (this.n % 10) * 200, y: Math.floor(this.n / 10) * 200 };
    this.n++;
    const c: ComponentInstance = { ...createComponent(this.doc, sym, at), ref, value, id: `c-${ref}`, ...patch };
    this.doc = addComponent(this.doc, c, sym);
    this.parts[ref] = c;
    return this;
  }

  pinAt(ref: string, pin: string): Point {
    const c = this.parts[ref];
    const sym = symOf(c.symbolId);
    const p = instancePins(c, sym).find((x) => x.id === pin);
    if (!p) throw new Error(`${ref} has no pin ${pin}`);
    return localToWorld(p, componentOrientation(c));
  }

  /** Join terminals "R1.1", "V1.+" … into net `name` (GND adds a ground symbol). */
  net(name: string, ...terms: string[]): this {
    if (name === 'GND' && !Object.values(this.parts).some((c) => c.symbolId === 'gnd')) this.part('gnd', `#GND`, 'GND');
    const all = name === 'GND' ? [...terms, '#GND.1'] : terms;
    for (const t of all) {
      const i = t.indexOf('.');
      const p = this.pinAt(t.slice(0, i), t.slice(i + 1));
      this.doc = { ...this.doc, texts: [...this.doc.texts, { id: `lbl${++this.labels}`, kind: 'label', x: p.x, y: p.y, text: name, size: 10, rotation: 0 }] };
    }
    return this;
  }

  set(ref: string, patch: Partial<ComponentInstance>): this {
    const c = { ...this.parts[ref], ...patch };
    this.parts[ref] = c;
    this.doc = { ...this.doc, components: this.doc.components.map((x) => (x.id === c.id ? c : x)) };
    return this;
  }
}

export const circuit = () => new CircuitBuilder();
export const id = (ref: string) => `c-${ref}`;
