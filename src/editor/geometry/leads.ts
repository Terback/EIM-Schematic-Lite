// Stretchable leads of physical breadboard parts (v0.9.4). Pure: no DOM.
//
// A part with `physical.leads` draws its metal leads per instance, below the body. An instance may
// move any lead tip (`ComponentInstance.leads`, symbol-local, like pin positions): the pin's anchor
// IS the tip, so every pin position in the editor (wires, snapping, junctions, mounting, No Connect
// markers, export) goes through `instancePins`. The body never moves or stretches; the lead runs
// from where it leaves the body, a short way along its original direction, then straight to the
// tip. Orientation (rotation, mirror, scale) applies to the tips like to any pin.

import type { ComponentInstance, LeadDef, PinDef, Point, SymbolDef } from '../../types';

export const LEAD_COLOR = '#a3a6ab';
export const LEAD_TIP = '#7d8086';
const DEFAULT_WIDTH = 1.3;
/** How far a stretched lead keeps its original direction before turning to the tip. */
const EXIT = 3;
/** Largest distance of a tip from its body exit point (keeps a stray drag from making a huge part). */
export const MAX_LEAD = 400;

const n = (v: number) => String(Math.round(v * 100) / 100);
const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6;

/** Does this symbol have stretchable leads? */
export const hasLeads = (sym: SymbolDef | undefined): boolean => !!sym?.physical?.leads?.length;

/** The lead whose tip is pin `pin`. */
export const leadOf = (sym: SymbolDef, pin: string): LeadDef | undefined => sym.physical?.leads?.find((l) => l.pin === pin);

/** Tip of a lead for this instance (custom, else the default = the pin position). */
export function leadTip(c: ComponentInstance, lead: LeadDef): Point {
  return c.leads?.[lead.pin] ?? lead.path[lead.path.length - 1];
}

/**
 * The symbol's pins as this instance has them: a stretched lead moves its pin to the tip. Same
 * order and ids as `sym.pins`; unchanged objects when nothing is stretched.
 */
export function instancePins(c: ComponentInstance, sym: SymbolDef): PinDef[] {
  const custom = c.leads;
  if (!custom || !hasLeads(sym)) return sym.pins;
  return sym.pins.map((p) => {
    const t = custom[p.id];
    return t && leadOf(sym, p.id) ? { ...p, x: t.x, y: t.y } : p;
  });
}

/** Is any lead of this instance stretched? */
export const hasCustomLeads = (c: ComponentInstance, sym: SymbolDef): boolean =>
  hasLeads(sym) && !!c.leads && Object.keys(c.leads).some((k) => !!leadOf(sym, k));

/** The polyline of a lead for this instance (symbol-local). */
export function leadPath(c: ComponentInstance, lead: LeadDef): Point[] {
  const tip = c.leads?.[lead.pin];
  const def = lead.path;
  if (!tip || same(tip, def[def.length - 1])) return def;
  const root = def[0];
  const next = def[1] ?? tip;
  const len = Math.hypot(next.x - root.x, next.y - root.y);
  const dist = Math.hypot(tip.x - root.x, tip.y - root.y);
  if (len < 1e-6 || dist < 1e-6) return [root, tip];
  const k = Math.min(EXIT, dist / 3);
  const knee = { x: root.x + ((next.x - root.x) / len) * k, y: root.y + ((next.y - root.y) / len) * k };
  return [root, knee, tip];
}

/** Lead artwork of an instance, in symbol-local coordinates (wrap it in the orientation). */
export function leadsMarkup(c: ComponentInstance, sym: SymbolDef): string {
  const leads = sym.physical?.leads;
  if (!leads?.length) return '';
  let s = '';
  for (const l of leads) {
    const pts = leadPath(c, l);
    const tip = pts[pts.length - 1];
    if (l.color && /^#[0-9a-f]{6}$/i.test(l.color)) {
      // Insulated flexible wire: a smooth curve through the knee, a dark edge, a tinned metal tip.
      const w = l.width ?? DEFAULT_WIDTH;
      const d =
        pts.length === 3
          ? `M ${n(pts[0].x)} ${n(pts[0].y)} Q ${n(pts[1].x)} ${n(pts[1].y)} ${n(tip.x)} ${n(tip.y)}`
          : `M ${pts.map((p) => `${n(p.x)} ${n(p.y)}`).join(' L ')}`;
      s +=
        `<path d="${d}" fill="none" stroke="#000000" stroke-opacity="0.35" stroke-width="${n(w + 1)}" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<path d="${d}" fill="none" stroke="${l.color}" stroke-width="${n(w)}" stroke-linecap="round" stroke-linejoin="round"/>` +
        `<circle cx="${n(tip.x)}" cy="${n(tip.y)}" r="${n(w * 0.55)}" fill="${LEAD_COLOR}" stroke="${LEAD_TIP}" stroke-width="0.4"/>`;
      continue;
    }
    s +=
      `<polyline points="${pts.map((p) => `${n(p.x)},${n(p.y)}`).join(' ')}" fill="none" stroke="${LEAD_COLOR}" ` +
      `stroke-width="${l.width ?? DEFAULT_WIDTH}" stroke-linecap="round" stroke-linejoin="round"/>` +
      `<circle cx="${n(tip.x)}" cy="${n(tip.y)}" r="0.9" fill="${LEAD_TIP}" stroke="none"/>`;
  }
  return s;
}

/** Local bounds of this instance's stretched lead tips (null when none are stretched). */
export function customLeadPoints(c: ComponentInstance, sym: SymbolDef): Point[] {
  if (!hasCustomLeads(c, sym)) return [];
  return sym.physical!.leads!.map((l) => leadTip(c, l));
}

/** Keep a tip within reach of its lead's body exit point. */
export function clampTip(lead: LeadDef, p: Point): Point {
  const r = lead.path[0];
  const d = Math.hypot(p.x - r.x, p.y - r.y);
  if (d <= MAX_LEAD) return p;
  return { x: r.x + ((p.x - r.x) / d) * MAX_LEAD, y: r.y + ((p.y - r.y) / d) * MAX_LEAD };
}

const SAFE_PIN = /^[\w\-.:+~]{1,64}$/;

/** Untrusted `leads` from files: finite points under safe pin ids; undefined when empty. */
export function parseLeads(v: unknown): Record<string, Point> | undefined {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return undefined;
  const out: Record<string, Point> = {};
  for (const [k, p] of Object.entries(v as Record<string, unknown>)) {
    if (!SAFE_PIN.test(k) || typeof p !== 'object' || p === null) continue;
    const { x, y } = p as { x?: unknown; y?: unknown };
    if (typeof x === 'number' && typeof y === 'number' && Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < 1e5 && Math.abs(y) < 1e5) {
      out[k] = { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 };
    }
  }
  return Object.keys(out).length ? out : undefined;
}
