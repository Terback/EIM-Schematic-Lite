import type { NoConnect, Point, SchematicDoc } from '../../types';
import { localToWorld } from '../geometry/orientation';
import { instancePins } from '../geometry/leads';
import { samePoint } from '../geometry/snap';
import { newId } from '../../utils/id';
import type { GetSym } from './docOps';

/**
 * No Connect markers (KiCad style): a small cross on an intentionally unused pin.
 * Graphics only: no electrical rule checking, never part of connectivity.
 */

/** Half the size of the cross (world units). */
export const NC_HALF = 4;
/** Fixed marker colour (not themed, like KiCad's blue no-connect flag). */
export const NC_COLOR = '#2f5bd3';
export const NC_STROKE = 1.5;

export const noConnectsOf = (doc: SchematicDoc): NoConnect[] => doc.noConnects ?? [];

/** World position of a marker's pin, or null if its component or pin no longer exists. */
export function noConnectPos(doc: SchematicDoc, m: NoConnect, getSym: GetSym): Point | null {
  const c = doc.components.find((x) => x.id === m.component);
  if (!c) return null;
  const pin = instancePins(c, getSym(c.symbolId)).find((p) => p.id === m.pin);
  return pin ? localToWorld(pin, c) : null;
}

/** All markers with a position (orphans skipped). */
export function placedNoConnects(doc: SchematicDoc, getSym: GetSym): { m: NoConnect; p: Point }[] {
  const out: { m: NoConnect; p: Point }[] = [];
  for (const m of noConnectsOf(doc)) {
    const p = noConnectPos(doc, m, getSym);
    if (p) out.push({ m, p });
  }
  return out;
}

/** The pin nearest to `p` within `tol` (world units), if any. */
export function pinNear(doc: SchematicDoc, p: Point, tol: number, getSym: GetSym): { component: string; pin: string; at: Point } | null {
  let best: { component: string; pin: string; at: Point; d: number } | null = null;
  for (const c of doc.components) {
    const sym = getSym(c.symbolId);
    // Breadboard holes are insertion points, not pins: no markers on them.
    if (sym.physical?.kind === 'breadboard') continue;
    for (const pin of instancePins(c, sym)) {
      const at = localToWorld(pin, c);
      const d = Math.hypot(at.x - p.x, at.y - p.y);
      if (d <= tol && (!best || d < best.d)) best = { component: c.id, pin: pin.id, at, d };
    }
  }
  return best && { component: best.component, pin: best.pin, at: best.at };
}

/**
 * Is something attached at this pin? A wire ending there, another component's pin, or a net
 * label anchored there (the editor's own attachment rule: purely geometric).
 */
export function pinAttached(doc: SchematicDoc, component: string, at: Point, getSym: GetSym): boolean {
  if (doc.wires.some((w) => samePoint(w.a, at) || samePoint(w.b, at))) return true;
  if (doc.texts.some((t) => t.kind === 'label' && samePoint(t, at))) return true;
  for (const c of doc.components) {
    if (c.id === component) continue;
    const sym = getSym(c.symbolId);
    // A pin inserted into a breadboard hole is not "connected" for No Connect purposes.
    if (sym.physical?.kind === 'breadboard') continue;
    if (instancePins(c, sym).some((pin) => samePoint(localToWorld(pin, c), at))) return true;
  }
  return false;
}

export type ToggleResult = { doc: SchematicDoc; outcome: 'added' | 'removed' } | { doc: null; outcome: 'connected' | 'none' };

/** X on a pin: add a marker, or remove the one already there. Never touches wires. */
export function toggleNoConnect(doc: SchematicDoc, p: Point, tol: number, getSym: GetSym): ToggleResult {
  const pin = pinNear(doc, p, tol, getSym);
  if (!pin) return { doc: null, outcome: 'none' };
  const list = noConnectsOf(doc);
  const existing = list.find((m) => m.component === pin.component && m.pin === pin.pin);
  if (existing) return { doc: { ...doc, noConnects: list.filter((m) => m !== existing) }, outcome: 'removed' };
  if (pinAttached(doc, pin.component, pin.at, getSym)) return { doc: null, outcome: 'connected' };
  return { doc: { ...doc, noConnects: [...list, { id: newId('n'), component: pin.component, pin: pin.pin }] }, outcome: 'added' };
}

/**
 * Keep markers consistent with the drawing: drop markers whose component was deleted, whose pin
 * no longer exists, whose pin now has something attached (a wire was connected), and duplicates.
 * Symbols that cannot be resolved (no pins known, e.g. a library still loading) keep their markers.
 * Returns the same document object when nothing changes.
 */
export function pruneNoConnects(doc: SchematicDoc, getSym: GetSym): SchematicDoc {
  const list = doc.noConnects;
  if (!list?.length) return doc;
  const seen = new Set<string>();
  const keep = list.filter((m) => {
    const key = `${m.component}\u0000${m.pin}`;
    if (seen.has(key)) return false;
    seen.add(key);
    const c = doc.components.find((x) => x.id === m.component);
    if (!c) return false;
    const sym = getSym(c.symbolId);
    if (!sym.pins.length) return true;
    const pin = instancePins(c, sym).find((x) => x.id === m.pin);
    if (!pin) return false;
    return !pinAttached(doc, c.id, localToWorld(pin, c), getSym);
  });
  return keep.length === list.length ? doc : { ...doc, noConnects: keep };
}

/** SVG for the markers (two strokes per marker, centred on the pin). */
export function renderNoConnects(doc: SchematicDoc, getSym: GetSym, editor: boolean, highlight: Set<string>, highlightColor?: string): string {
  const placed = placedNoConnects(doc, getSym);
  if (!placed.length) return '';
  const f = (v: number) => String(Math.round(v * 100) / 100);
  let s = `<g stroke="${NC_COLOR}" stroke-width="${NC_STROKE}" stroke-linecap="round" fill="none">`;
  for (const { m, p } of placed) {
    const hl = highlight.has(m.id) && highlightColor ? ` stroke="${highlightColor}"` : '';
    const data = editor ? ` data-id="${m.id}"` : '';
    s +=
      `<path d="M${f(p.x - NC_HALF)} ${f(p.y - NC_HALF)}L${f(p.x + NC_HALF)} ${f(p.y + NC_HALF)}` +
      `M${f(p.x + NC_HALF)} ${f(p.y - NC_HALF)}L${f(p.x - NC_HALF)} ${f(p.y + NC_HALF)}"${hl}${data}/>`;
  }
  return s + '</g>';
}
