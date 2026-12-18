// V2 simulation overlay (editor only; never in renderScene, exports, the document or history).
//  - pinned probes: a marker at the measured pin / part and a tag with the live value (no value
//    when the simulation is stopped: values are never stored);
//  - while running: LED glow from current, switch / button / potentiometer state badges, and a
//    temporary hover probe (net voltage, or a part's voltage and current).

import { useEditor } from '../../store/editorStore';
import type { ComponentInstance, Point, SymbolDef } from '../../types';
import { componentBodyRect, componentOrientation } from '../../editor/geometry/bounds';
import { instancePins } from '../../editor/geometry/leads';
import { localToWorld } from '../../editor/geometry/orientation';
import { netAtPoint } from '../netlist/query';
import { probeLabel, probeReading } from '../probes';
import { formatSi } from '../models/values';
import { useSim, type SimRun } from './simStore';
import { simBindingOf } from '../models/compile';

const LED_GLOW: Record<string, string> = {
  Red: '#ff2a2a',
  Orange: '#ff8a00',
  Yellow: '#ffe14d',
  Green: '#2bff6a',
  Blue: '#3d7bff',
  White: '#ffffff',
  Purple: '#b04dff',
};

function pinPoint(c: ComponentInstance, sym: SymbolDef, pin: string): Point | null {
  const p = instancePins(c, sym).find((x) => x.id === pin);
  return p ? localToWorld(p, componentOrientation(c)) : null;
}

/** A tag: rounded box with text, anchored at `at` (screen-size constant). */
function Tag({ at, text, color, z, testId, dim }: { at: Point; text: string; color: string; z: number; testId?: string; dim?: boolean }) {
  const fs = 11 / z;
  const w = (text.length * 6.3 + 10) / z;
  const h = 16 / z;
  const x = at.x + 6 / z;
  const y = at.y - h - 6 / z;
  return (
    <g data-testid={testId} opacity={dim ? 0.75 : 1}>
      <line x1={at.x} y1={at.y} x2={x} y2={y + h} stroke={color} strokeWidth={1.2 / z} />
      <rect x={x} y={y} width={w} height={h} rx={3 / z} fill="#ffffff" fillOpacity={0.94} stroke={color} strokeWidth={1.2 / z} />
      <text x={x + 5 / z} y={y + h / 2} dominantBaseline="central" fontSize={fs} fontFamily="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" fill="#0f172a">
        {text}
      </text>
    </g>
  );
}

export function SimOverlay() {
  const doc = useEditor((s) => s.doc);
  const getSym = useEditor((s) => s.getSym);
  const z = useEditor((s) => s.view.zoom);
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
      if (r.state2 && r.model !== 'capacitor' && r.model !== 'inductor') {
        const on = r.state2 === 'closed' || r.state2 === 'pressed';
        const text = r.model === 'potentiometer' ? r.state2.replace('wiper ', '') : r.model === 'spdt' ? r.state2.replace('common ', '') : r.state2;
        const fs = 10 / z;
        const w = (text.length * 6 + 8) / z;
        out.push(
          <g key={`st${c.id}`} data-testid="sim-state" data-state={r.state2}>
            <rect x={cx - w / 2} y={body.y + body.h + 3 / z} width={w} height={14 / z} rx={7 / z} fill={on ? '#16a34a' : '#e2e8f0'} />
            <text x={cx} y={body.y + body.h + 10 / z} textAnchor="middle" dominantBaseline="central" fontSize={fs} fontFamily="system-ui, sans-serif" fill={on ? '#ffffff' : '#334155'}>
              {text}
            </text>
          </g>,
        );
      }
    }
  }

  // Pinned probes.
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
    out.push(
      <g key={`pr${p.id}`} data-testid="probe-tag" data-probe={p.id} data-value={value ?? ''}>
        {p.kind === 'voltage' ? (
          <circle cx={at.x} cy={at.y} r={4 / z} fill={color} stroke="#ffffff" strokeWidth={1.2 / z} />
        ) : (
          <path d={`M${at.x - 4 / z} ${at.y + 4 / z}L${at.x + 4 / z} ${at.y - 4 / z}`} stroke={color} strokeWidth={2.4 / z} strokeLinecap="round" />
        )}
        <Tag at={at} text={value === null ? label : `${label} = ${value}`} color={color} z={z} dim={value === null} />
      </g>,
    );
  }

  // Temporary probe: what is under the mouse (running only, select / probe tools).
  if (running && res && hover && (tool === 'select' || tool === 'probe')) {
    const text = hoverText(res, hover, pointer, z, doc.components, getSym);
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
    if (!r) return simBindingOf(sym) ? null : `${name}: no simulation model`;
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
