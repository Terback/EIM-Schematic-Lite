// Editor overlay of the Compare panel (V2 Milestone 7; never exported): an outline on every
// compared part (green = matches, red = involved in a difference, amber dashed = only in one
// view), and for the focused difference its pins, breadboard holes and wires.

import { useEditor } from '../../store/editorStore';
import { componentBodyRect, inflate } from '../../editor/geometry/bounds';
import { wireCenterline } from '../../editor/geometry/jumperPath';
import { terminalKey } from '../netlist/identity';
import { useNetlist } from './netUi';
import { findingPins, useCompare, useComparison } from './compareUi';
import { STATUS_COLOR } from './ComparePanel';

const FOCUS = '#dc2626';
const HOLE = '#f97316';

export function CompareOverlay() {
  const open = useCompare((s) => s.open);
  const focused = useCompare((s) => s.focused);
  const r = useComparison();
  const doc = useEditor((s) => s.doc);
  const getSym = useEditor((s) => s.getSym);
  const z = useEditor((s) => s.view.zoom);
  const nl = useNetlist(open);
  if (!open || !r || !nl) return null;
  const out: React.ReactNode[] = [];

  for (const c of doc.components) {
    const st = r.status[c.id];
    if (!st) continue;
    const rect = inflate(componentBodyRect(c, getSym(c.symbolId)), 4);
    out.push(
      <rect
        key={`st${c.id}`}
        x={rect.x}
        y={rect.y}
        width={rect.w}
        height={rect.h}
        rx={3 / z}
        fill="none"
        stroke={STATUS_COLOR[st]}
        strokeOpacity={st === 'ok' ? 0.55 : 0.9}
        strokeWidth={(st === 'ok' ? 1.2 : 2) / z}
        strokeDasharray={st === 'missing' || st === 'extra' ? `${5 / z} ${3 / z}` : undefined}
        data-testid="compare-status"
        data-status={st}
        data-id={c.id}
      />,
    );
  }

  const f = focused?.kind === 'finding' ? r.findings[focused.i] : undefined;
  if (f) {
    const pinAt = new Map<string, { x: number; y: number }>();
    for (const ct of nl.components) for (const p of ct.pins) pinAt.set(terminalKey({ component: ct.component, pin: p.pin }), p.at);
    const nets = new Set<number>();
    const seen = new Set<string>();
    for (const t of findingPins(f, r)) {
      // A finding may name the same terminal twice (e.g. once per side): draw it once.
      if (seen.has(terminalKey(t))) continue;
      seen.add(terminalKey(t));
      const at = pinAt.get(terminalKey(t));
      const net = nl.netOfTerminal.get(terminalKey(t));
      if (net !== undefined) nets.add(net);
      if (!at) continue;
      out.push(<circle key={`fp${t.component}/${t.pin}`} cx={at.x} cy={at.y} r={7 / z + 1} fill="none" stroke={FOCUS} strokeWidth={2.2 / z} data-testid="compare-pin" />);
    }
    const holes = r.current !== 'schematic' ? (f.holes ?? []) : [];
    for (const t of holes) {
      const at = pinAt.get(terminalKey(t));
      if (!at) continue;
      out.push(<circle key={`fh${t.component}/${t.pin}`} cx={at.x} cy={at.y} r={4 / z + 1} fill={HOLE} fillOpacity={0.45} stroke={HOLE} strokeWidth={1.2 / z} data-testid="compare-hole" />);
    }
    const wires = new Set(nl.nets.filter((n) => nets.has(n.index)).flatMap((n) => n.wires));
    for (const w of doc.wires) {
      if (!wires.has(w.id)) continue;
      out.push(
        <polyline
          key={`fw${w.id}`}
          points={wireCenterline(w).map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke={FOCUS}
          strokeOpacity={0.4}
          strokeWidth={Math.max(5 / z, (w.width ?? 1.5) + 3 / z)}
          strokeLinecap="round"
          strokeLinejoin="round"
          data-testid="compare-wire"
        />,
      );
    }
  }

  return (
    <g pointerEvents="none" data-testid="compare-overlay">
      {out}
    </g>
  );
}
