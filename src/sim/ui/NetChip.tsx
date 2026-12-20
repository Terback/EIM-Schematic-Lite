// Status bar: the highlighted net (V2). Session only.

import { useEditor } from '../../store/editorStore';
import { netOfAnchor } from '../netlist';
import { useNetlist } from './netUi';
import { NET_COLOR } from './NetOverlay';

export function NetChip() {
  const highlight = useEditor((s) => s.netHighlight);
  const clear = useEditor((s) => s.setNetHighlight);
  const nl = useNetlist(!!highlight);
  const net = nl && highlight ? netOfAnchor(nl, highlight) : null;
  if (!net) return null;
  const pins = net.terminals.length;
  return (
    <span className="flex shrink-0 items-center gap-1.5 rounded px-1.5 py-0.5" style={{ background: '#fff7ed', color: '#9a3412' }} data-testid="net-chip">
      <span className="h-2 w-2 rounded-full" style={{ background: NET_COLOR }} />
      <span>
        Net <b data-testid="net-key">{net.key}</b> · {pins} {pins === 1 ? 'pin' : 'pins'}
        {net.isGround ? ' · ground' : ''}
      </span>
      <button className="px-0.5 text-[14px] leading-none opacity-60 hover:opacity-100" title="Clear net highlight (Esc)" onClick={() => clear(null)}>
        ×
      </button>
    </span>
  );
}
