// V2 simulation overlay (editor only; never in renderScene, exports, the document or history).
//  - pinned probes: a marker at the measured pin / part and a tag with the live value (no value
//    when the simulation is stopped: values are never stored);
//  - while running: LED glow from current, switch / button / potentiometer state badges, and a
//    temporary hover probe (net voltage, or a part's voltage and current).
// Probe tags can be dragged to avoid overlaps (Probe.tagOffset: a saved display preference, one
// undo step per drag); double-click a tag to put it back.

import { useEditor } from '../../store/editorStore';
import type { ComponentInstance, Point, SymbolDef } from '../../types';
import { componentBodyRect, componentOrientation } from '../../editor/geometry/bounds';
import { instancePins } from '../../editor/geometry/leads';
import { localToWorld } from '../../editor/geometry/orientation';
import { netAtPoint } from '../netlist/query';
import { probeLabel, probeReading, updateProbe } from '../probes';
import type { Probe } from '../../types';
import { formatSi } from '../models/values';
import { useSim, type SimRun } from './simStore';
import { simBindingOf } from '../models/compile';

import { LED_GLOW } from '../export/results';
import { segmentGlowSvg } from './simArtwork';
import { placeTags, tagRect } from './tagLayout';
import { useUiScale } from '../../ui/scale';

function pinPoint(c: ComponentInstance, sym: SymbolDef, pin: string): Point | null {
  const p = instancePins(c, sym).find((x) => x.id === pin);
  return p ? localToWorld(p, componentOrientation(c)) : null;
}

/** A tag: rounded box with text, anchored at `at` (screen-size constant), optionally moved by `off` (world units). */
function Tag({ at, text, color, z, testId, dim, off, onGrab, onReset }: { at: Point; text: string; color: string; z: number; testId?: string; dim?: boolean; off?: Point; onGrab?: (e: React.PointerEvent) => void; onReset?: (e: React.MouseEvent) => void; }) {
  const fs = 11 / z;
  const { x, y, w, h } = tagRect(at, text, z, off);
  // Leader from the anchor to the nearest point of the box.
  const lx = Math.max(x, Math.min(at.x, x + w));
  const ly = Math.max(y, Math.min(at.y, y + h));
  return (
    <g data-testid={testId} opacity={dim ? 0.75 : 1}>
      <line x1={at.x} y1={at.y} x2={lx} y2={ly} stroke={color} strokeWidth={1.2 / z} />
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        rx={3 / z}
        fill="#ffffff"
        fillOpacity={0.94}
        stroke={color}
        strokeWidth={1.2 / z}
        {...(onGrab ? { pointerEvents: 'all', style: { cursor: 'move' }, onPointerDown: onGrab, onDoubleClick: onReset, 'data-testid': 'probe-tag-box' } : {})}
      />
      <text x={x + 5 / z} y={y + h / 2} dominantBaseline="central" fontSize={fs} fontFamily="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" fill="#0f172a">
        {text}
      </text>
    </g>
  );
}

export function SimOverlay() {
  const doc = useEditor((s) => s.doc);
  const getSym = useEditor((s) => s.getSym);
  const zoom = useEditor((s) => s.view.zoom);
  // Tags and badges are screen-sized: they follow the Interface Scale (V2.0.1), never the
  // drawing. `z` = Canvas Zoom / Interface Scale; pointer drags use the Canvas Zoom alone.
  const ui = useUiScale((s) => s.effective) || 1;
  const z = zoom / ui;
  const hover = useEditor((s) => s.hover);
  const pointer = useEditor((s) => s.pointer);
  const tool = useEditor((s) => s.tool.kind);
  const running = useSim((s) => s.running);
  const res = useSim((s) => s.result);
  const probes = doc.probes ?? [];
  if (!running && !probes.length) return null;
  const out: React.ReactNode[] = [];
  const byId = new Map(doc.components.map((c) => [c.id, c]));

  if (running && res) {
    for (const c of doc.components) {
      const r = res.parts.get(c.id);
      if (!r) continue;
      const sym = getSym(c.symbolId);
      const body = componentBodyRect(c, sym);
      const cx = body.x + body.w / 2;
      const cy = body.y + body.h / 2;
      if (r.brightness !== undefined && r.brightness > 0.002) {
        const colour = res.compiled.parts.get(c.id)?.led?.colour ?? 'Red';
        const rad = Math.max(body.w, body.h) * (0.45 + 0.35 * r.brightness);
        out.push(
          <g key={`glow${c.id}`} data-testid="led-glow" data-brightness={r.brightness.toFixed(3)}>
            <defs>
              <radialGradient id={`simglow-${c.id}`}>
                <stop offset="0" stopColor={LED_GLOW[colour] ?? '#ff2a2a'} stopOpacity={0.15 + 0.7 * r.brightness} />
                <stop offset="1" stopColor={LED_GLOW[colour] ?? '#ff2a2a'} stopOpacity={0} />
              </radialGradient>
            </defs>
            <circle cx={cx} cy={cy} r={rad} fill={`url(#simglow-${c.id})`} />
          </g>,
        );
      }
      const seg = segmentGlowSvg(c, sym, r.segments);
      if (seg) out.push(<g key={`seg${c.id}`} data-testid="segment-glow" data-lit={Object.entries(r.segments ?? {}).filter(([, b]) => b > 0.002).map(([s]) => s).join('')} dangerouslySetInnerHTML={{ __html: seg }} />);
      if (r.state2 && r.model !== 'capacitor' && r.model !== 'inductor') {
        const on = r.state2 === 'closed' || r.state2 === 'pressed';
        const text = r.model === 'potentiometer' ? r.state2.replace('wiper ', '') : r.model === 'spdt' ? r.state2.replace('common ', '') : r.state2;
        const fs = 10 / z;
        const w = (text.length * 6 + 8) / z;
        // Below the body. A 555 has its GND pin and value text there (and pin names inside the
        // body), so its badge starts right of them instead of covering the symbol.
        const top = body.y + body.h + 3 / z;
        const bx = r.model === 'timer' ? cx + Math.max(18 / z, 22) + w / 2 : cx;
        out.push(
          <g key={`st${c.id}`} data-testid="sim-state" data-state={r.state2}>
            <rect x={bx - w / 2} y={top} width={w} height={14 / z} rx={7 / z} fill={on ? '#16a34a' : '#e2e8f0'} />
            <text x={bx} y={top + 7 / z} textAnchor="middle" dominantBaseline="central" fontSize={fs} fontFamily="system-ui, sans-serif" fill={on ? '#ffffff' : '#334155'}>
              {text}
            </text>
          </g>,
        );
      }
    }
  }

  // Pinned probes.
  const tagged: { p: Probe; c: ComponentInstance; at: Point; label: string; value: string | null; color: string }[] = [];
  for (const p of probes) {
    const c = byId.get(p.component);
    if (!c) continue;
    const sym = getSym(c.symbolId);
    const color = p.color ?? '#2563eb';
    let at: Point | null;
    if (p.kind === 'voltage') at = pinPoint(c, sym, p.pin ?? '');
    else {
      const b = componentBodyRect(c, sym);
      at = { x: b.x + b.w, y: b.y };
    }
    if (!at) continue;
    const label = probeLabel(p, doc, getSym);
    const value = running && res ? probeReading(p, res.nl, res).text : null;
    tagged.push({ p, c, at, label, value, color });
  }
  const tagText = (t: (typeof tagged)[number]) => (t.value === null ? t.label : `${t.label} = ${t.value}`);
  const offs = placeTags(tagged.map((t) => ({ at: t.at, text: tagText(t), off: t.p.tagOffset })), z);
  tagged.forEach(({ p, at, label, value, color }, i) => {
    out.push(
      <g key={`pr${p.id}`} data-testid="probe-tag" data-probe={p.id} data-value={value ?? ''}>
        {p.kind === 'voltage' ? (
          <circle cx={at.x} cy={at.y} r={4 / z} fill={color} stroke="#ffffff" strokeWidth={1.2 / z} />
        ) : (
          <path d={`M${at.x - 4 / z} ${at.y + 4 / z}L${at.x + 4 / z} ${at.y - 4 / z}`} stroke={color} strokeWidth={2.4 / z} strokeLinecap="round" />
        )}
        <Tag at={at} text={value === null ? label : `${label} = ${value}`} color={color} z={z} dim={value === null} off={offs[i]} onGrab={(e) => grabTag(e, p, zoom, offs[i])} onReset={(e) => resetTag(e, p)} />
      </g>,
    );
  });

  // Temporary probe: what is under the mouse (running only, select / probe tools).
  if (running && res && hover && (tool === 'select' || tool === 'probe')) {
    const text = hoverText(res, hover, pointer, zoom, doc.components, getSym);
    if (text) {
      out.push(
        <g key="hover" data-testid="hover-probe">
          <Tag at={{ x: pointer.x + 8 / z, y: pointer.y - 4 / z }} text={text} color="#64748b" z={z} />
        </g>,
      );
    }
  }

  return (
    <g pointerEvents="none" data-testid="sim-overlay">
      {out}
    </g>
  );
}

/** Double-click a probe tag: back to its default position (one undo step). */
function resetTag(e: React.MouseEvent, p: Probe) {
  e.stopPropagation();
  const s = useEditor.getState();
  const cur = (s.doc.probes ?? []).find((x) => x.id === p.id);
  if (cur?.tagOffset) s.commit(updateProbe(s.doc, p.id, { tagOffset: undefined }));
}

/** Drag a probe tag: live preview, one undo step at the end. */
function grabTag(e: React.PointerEvent, p: Probe, z: number, from?: Point) {
  if (e.button !== 0) return;
  e.stopPropagation();
  e.preventDefault();
  const base = useEditor.getState().doc;
  const x0 = e.clientX;
  const y0 = e.clientY;
  const orig = p.tagOffset ?? from ?? { x: 0, y: 0 };
  let moved = false;
  const move = (ev: PointerEvent) => {
    const dx = (ev.clientX - x0) / z;
    const dy = (ev.clientY - y0) / z;
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
    moved = true;
    useEditor.getState().setDocTransient(updateProbe(base, p.id, { tagOffset: { x: Math.round(orig.x + dx), y: Math.round(orig.y + dy) } }));
  };
  const up = () => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    const s = useEditor.getState();
    if (moved && s.doc !== base) s.commit(s.doc, base);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}

function hoverText(res: SimRun, hover: NonNullable<ReturnType<typeof useEditor.getState>['hover']>, pointer: Point, z: number, comps: ComponentInstance[], getSym: (id: string) => SymbolDef): string | null {
  const nl = res.nl;
  const netText = (net: number | undefined) => {
    if (net === undefined) return null;
    const st = res.netState[net];
    const v = st === 'ok' ? formatSi(res.netV[net], 'V') : st === 'floating' ? 'floating' : st === 'failed' ? '—' : 'not simulated';
    return `${nl.nets[net].key}: ${v}`;
  };
  if (hover.type === 'wire') return netText(nl.netOfWire.get(hover.id));
  if (hover.type === 'junction') return netText(nl.netOfJunction.get(hover.id));
  if (hover.type === 'text') return netText(nl.netOfLabel.get(hover.id));
  if (hover.type === 'component') {
    const pin = netAtPoint(nl, hover.id, pointer, 8 / z);
    if (pin) return netText(pin.net.index);
    const r = res.parts.get(hover.id);
    const c = comps.find((x) => x.id === hover.id);
    if (!c) return null;
    const sym = getSym(c.symbolId);
    const name = res.compiled.parts.get(hover.id)?.name ?? c.ref;
    if (!r) return simBindingOf(sym, c) || sym.physical?.kind === 'breadboard' ? null : `${name}: no simulation model`;
    if (r.state === 'floating') return `${name}: floating`;
    if (r.state !== 'ok') return `${name}: ${r.state === 'failed' ? '—' : 'not simulated'}`;
    const parts = [`${name}:`];
    if (r.v !== undefined) parts.push(formatSi(r.v, 'V'));
    if (r.i !== undefined) parts.push(formatSi(r.i, 'A'));
    if (r.brightness !== undefined) parts.push(`${Math.round(r.brightness * 100)} %`);
    return parts.join(' ');
  }
  return null;
}
