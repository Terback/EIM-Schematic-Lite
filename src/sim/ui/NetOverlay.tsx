// Editor overlay (never exported): the highlighted net and the Connections panel's markers.

import { useEditor } from '../../store/editorStore';
import { textItemLayout, inflate } from '../../editor/geometry/bounds';
import { wireCenterline } from '../../editor/geometry/jumperPath';
import { netMembers, netOfAnchor, type Severity } from '../netlist';
import { useNetlist, useNetUi } from './netUi';

export const NET_COLOR = '#f97316';
export const SEVERITY_COLOR: Record<Severity, string> = { error: '#dc2626', warning: '#d97706', info: '#0284c7' };

export function NetOverlay() {
  const highlight = useEditor((s) => s.netHighlight);
  const panel = useEditor((s) => s.connectionsOpen);
  const doc = useEditor((s) => s.doc);
  const z = useEditor((s) => s.view.zoom);
  const focused = useNetUi((s) => s.focused);
  const nl = useNetlist(!!highlight || panel);
  if (!nl) return null;
  const out: React.ReactNode[] = [];

  const net = highlight ? netOfAnchor(nl, highlight) : null;
  if (net) {
    const wires = new Set(net.wires);
    for (const w of doc.wires) {
      if (!wires.has(w.id)) continue;
      out.push(
        <polyline
          key={`nw${w.id}`}
          points={wireCenterline(w).map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke={NET_COLOR}
          strokeOpacity={0.55}
          strokeWidth={Math.max(5 / z, (w.width ?? 1.5) + 3 / z)}
          strokeLinecap="round"
          strokeLinejoin="round"
          data-testid="net-wire"
        />,
      );
    }
    for (const m of netMembers(nl, net)) {
      out.push(<circle key={`nt${m.terminal.component}/${m.terminal.pin}`} cx={m.at.x} cy={m.at.y} r={4 / z + 1} fill={NET_COLOR} fillOpacity={0.75} data-testid="net-pin" />);
    }
    for (const id of net.labels) {
      const t = doc.texts.find((x) => x.id === id);
      if (!t) continue;
      const r = inflate(textItemLayout(t).rect, 2);
      out.push(<rect key={`nl${id}`} x={r.x} y={r.y} width={r.w} height={r.h} fill={NET_COLOR} fillOpacity={0.15} stroke={NET_COLOR} strokeWidth={1.2 / z} rx={2 / z} />);
    }
  }

  if (panel) {
    nl.diagnostics.forEach((d, i) => {
      const isFocused = i === focused;
      const pts = d.at.points ?? [];
      for (const [k, p] of pts.entries()) {
        out.push(
          <circle
            key={`dg${i}-${k}`}
            cx={p.x}
            cy={p.y}
            r={(isFocused ? 9 : 6) / z + 1}
            fill="none"
            stroke={SEVERITY_COLOR[d.severity]}
            strokeWidth={(isFocused ? 2.5 : 1.5) / z}
            strokeDasharray={d.severity === 'info' ? `${3 / z} ${2 / z}` : undefined}
            data-testid="diagnostic-marker"
          />,
        );
      }
    });
  }

  return (
    <g pointerEvents="none" data-testid="net-overlay">
      {out}
    </g>
  );
}
