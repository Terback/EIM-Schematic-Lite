// Editor side of V2 connectivity: the current netlist (cached per document), net highlighting and
// diagnostic focus. Session state only: nothing here changes the document or its history.

import { useMemo } from 'react';
import { create } from 'zustand';
import { useEditor } from '../../store/editorStore';
import type { Rect, SchematicDoc } from '../../types';
import type { GetSym } from '../../editor/tools/docOps';
import { componentBodyRect, inflate, textItemLayout, unionRect } from '../../editor/geometry/bounds';
import { wireRect } from '../../editor/geometry/jumperPath';
import { fitRect } from '../../editor/geometry/view';
import { extractNetlist, netAtPoint, netOfAnchor, type Diagnostic, type NetAnchor, type Netlist } from '../netlist';

/** Pick distance for pins, in screen pixels. */
const PIN_PICK_PX = 8;

let cache: { doc: SchematicDoc; official: unknown; custom: unknown; nl: Netlist } | null = null;

/** The netlist of a document, extracted once per document snapshot and library state. */
export function netlistOf(doc: SchematicDoc, getSym: GetSym, official: unknown, custom: unknown): Netlist {
  if (cache && cache.doc === doc && cache.official === official && cache.custom === custom) return cache.nl;
  const nl = extractNetlist(doc, getSym);
  cache = { doc, official, custom, nl };
  return nl;
}

export function currentNetlist(): Netlist {
  const s = useEditor.getState();
  return netlistOf(s.doc, s.getSym, s.officialLibrary, s.customLibrary);
}

/** The current netlist while `enabled` (null otherwise: nothing is computed). */
export function useNetlist(enabled: boolean): Netlist | null {
  const doc = useEditor((s) => s.doc);
  const getSym = useEditor((s) => s.getSym);
  const official = useEditor((s) => s.officialLibrary);
  const custom = useEditor((s) => s.customLibrary);
  return useMemo(() => (enabled ? netlistOf(doc, getSym, official, custom) : null), [enabled, doc, getSym, official, custom]);
}

/** Panel ↔ overlay: which diagnostic is focused (index into the current list). */
export const useNetUi = create<{ focused: number | null; setFocused: (i: number | null) => void }>((set) => ({
  focused: null,
  setFocused: (focused) => set({ focused }),
}));

/** The anchor under the mouse: a pin of the hovered part, a wire, a net label or a junction. */
export function anchorUnderCursor(nl: Netlist): NetAnchor | null {
  const s = useEditor.getState();
  const h = s.hover;
  if (!h || h.type === 'refimage') return null;
  if (h.type === 'wire') return { wire: h.id };
  if (h.type === 'junction') return { junction: h.id };
  if (h.type === 'text') return s.doc.texts.some((t) => t.id === h.id && t.kind === 'label') ? { label: h.id } : null;
  if (h.type === 'component' || h.type === 'label') {
    const hit = netAtPoint(nl, h.id, s.pointer, PIN_PICK_PX / s.view.zoom);
    return hit ? { terminal: hit.terminal } : null;
  }
  return null;
}

/** ` (KiCad "highlight net"): highlight the net under the cursor; again on the same net clears. */
export function toggleNetHighlight() {
  const s = useEditor.getState();
  const nl = currentNetlist();
  const a = anchorUnderCursor(nl);
  if (!a) {
    if (s.netHighlight) s.setNetHighlight(null);
    else s.showToast('Point at a wire, a pin or a net label, then press ` to highlight its net.');
    return;
  }
  const cur = s.netHighlight && netOfAnchor(nl, s.netHighlight);
  const next = netOfAnchor(nl, a);
  s.setNetHighlight(cur && next && cur.index === next.index ? null : a);
}

/** World rectangle covering what a diagnostic points at. */
export function diagnosticRect(doc: SchematicDoc, getSym: GetSym, nl: Netlist, d: Diagnostic): Rect | null {
  let r: Rect | null = null;
  const add = (x: Rect) => (r = unionRect(r, x));
  for (const p of d.at.points ?? []) add({ x: p.x, y: p.y, w: 0, h: 0 });
  for (const id of d.at.components ?? []) {
    const c = doc.components.find((x) => x.id === id);
    if (c) add(componentBodyRect(c, getSym(c.symbolId)));
  }
  for (const t of d.at.terminals ?? []) {
    const pin = nl.components.find((c) => c.component === t.component)?.pins.find((p) => p.pin === t.pin);
    if (pin) add({ x: pin.at.x, y: pin.at.y, w: 0, h: 0 });
  }
  if (!r) {
    for (const id of d.at.wires ?? []) {
      const w = doc.wires.find((x) => x.id === id);
      if (w) add(wireRect(w));
    }
    for (const id of d.at.texts ?? []) {
      const t = doc.texts.find((x) => x.id === id);
      if (t) add(textItemLayout(t).rect);
    }
  }
  return r;
}

/** Select what a diagnostic is about and bring it into view (no document change). */
export function focusDiagnostic(i: number) {
  const nl = currentNetlist();
  const d = nl.diagnostics[i];
  if (!d) return;
  useNetUi.getState().setFocused(i);
  showDiagnostic(d, nl);
}

/** Select and frame what a diagnostic points at (V2 simulation diagnostics use it too). */
export function showDiagnostic(d: Diagnostic, nl: Netlist) {
  const s = useEditor.getState();
  const ids = [...(d.at.components ?? []), ...(d.at.terminals ?? []).map((t) => t.component), ...(d.at.wires ?? []), ...(d.at.texts ?? [])];
  s.setSelection([...new Set(ids)]);
  if (d.at.net !== undefined) {
    const n = nl.nets[d.at.net];
    const a: NetAnchor | null = n.wires[0] ? { wire: n.wires[0] } : n.terminals[0] ? { terminal: n.terminals[0] } : n.labels[0] ? { label: n.labels[0] } : null;
    if (a) s.setNetHighlight(a);
  }
  const r = diagnosticRect(s.doc, s.getSym, nl, d);
  if (!r) return;
  const box = inflate(r, 30);
  const { width, height } = s.viewport;
  // Bring it into view; never zoom out of a closer view just to frame a small target.
  const fit = fitRect(box, width, height, 60, 2.5);
  const zoom = Math.min(Math.max(fit.zoom, Math.min(s.view.zoom, 2.5)), 2.5);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  s.setView({ zoom, offsetX: width / 2 - cx * zoom, offsetY: height / 2 - cy * zoom });
}
