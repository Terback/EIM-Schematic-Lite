import { useEditor } from '../../store/editorStore';
import { Modal } from './Modal';
import { BRAND_BY, PRODUCT_NAME, PRODUCT_STAGE, TAGLINE } from '../../brand';

/** Build id set by the Beta deployment (commit), shown so testers can say which build they used. */
const BUILD: unknown = import.meta.env.VITE_BUILD;

const ROWS: [string, string][] = [
  ['A', 'Add component (search)'],
  ['P', 'Add power symbol'],
  ['W', 'Draw wire from cursor'],
  ['R', 'Rotate 90° CCW (also while placing/moving)'],
  ['M', 'Move (wires stay)'],
  ['G', 'Drag (wires follow)'],
  ['E / Double-click', 'Edit properties (wires: colour; E with several wires selected edits them all)'],
  ['X / Y', 'Mirror across X / Y axis'],
  ['X on a pin', 'No Connect marker on / off (nothing selected; mouse on the pin)'],
  ['J', 'Connect wires at cursor (junction)'],
  ['`', 'Highlight the net of the wire, pin or label under the cursor (again / Esc clears)'],
  ['Run DC / Transient', 'Toolbar: simulation on / off; the box next to it picks DC or Transient (saved with the project). While running, hover to read, click switches, hold push buttons'],
  ['Waveform viewer', 'Transient: click = cursor A (the schematic shows values there), Shift+click = cursor B, drag a cursor, wheel = zoom time, drag = pan, double-click = fit'],
  ['Probe', 'Toolbar: click a wire / pin (voltage) or a part (current) to pin a probe; again removes; Esc ends'],
  ['Record', 'Toolbar: Lesson Recorder. Records this tab (choose “This tab” when the browser asks) with your narration; keep working while recording; pause, mute and stop in the toolbar; download the video at the end'],
  ['Probe tag', 'Drag a pinned probe’s tag out of the way (saved, undoable); double-click puts it back'],
  ['B', 'Edit the leads of one resistor, diode, capacitor, LED or TO-92 (drag a tip; snaps to holes; Alt = free; B / Esc to finish)'],
  ['T / L', 'Text / net label'],
  ['Delete', 'Delete hovered or selected'],
  ['Esc', 'Cancel / finish current operation'],
  ['Ctrl+D', 'Duplicate'],
  ['Ctrl+C / Ctrl+V', 'Copy / paste'],
  ['Ctrl+A', 'Select all'],
  ['Ctrl+Z', 'Undo'],
  ['Ctrl+Y / Ctrl+Shift+Z', 'Redo'],
  ['Ctrl+S / Ctrl+O', 'Save / open project'],
  ['Ctrl+E', 'Export'],
  ['Home', 'Fit all into view'],
  ['Wheel / Middle drag', 'Zoom / pan'],
  ['/', 'Flip wire elbow while drawing'],
  ['Shift', 'While drawing a shape: square / circle / 45° line'],
  ['Right-click', 'Shape menu: bring to front / forward, send backward / to back'],
];

export function HelpDialog() {
  const setDialog = useEditor((s) => s.setDialog);
  return (
    <Modal title="Keyboard Shortcuts" onClose={() => setDialog(null)} width={460}>
      <p className="mb-3 text-[12px] text-slate-500">
        Single-key commands act on the selection — or, if nothing is selected, on the object under the mouse cursor.
      </p>
      <p className="mb-3 text-[12px] text-slate-500">
        Shapes (toolbar Shapes menu): drag to draw; drag the handles of a selected shape to resize it; E edits its style.
      </p>
      <table className="w-full">
        <tbody>
          {ROWS.map(([k, v]) => (
            <tr key={k} className="border-b border-slate-100 last:border-0">
              <td className="py-1 pr-3">
                {k.split(' / ').map((part, i) => (
                  <span key={part}>
                    {i > 0 && <span className="text-slate-400"> / </span>}
                    <kbd className="kbd">{part}</kbd>
                  </span>
                ))}
              </td>
              <td className="py-1 text-slate-600">{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-4 border-t border-slate-100 pt-2 text-[11px] text-slate-400" data-testid="help-about">
        {PRODUCT_NAME} {BRAND_BY}{PRODUCT_STAGE ? ` · ${PRODUCT_STAGE}` : ''} · {TAGLINE}
        {typeof BUILD === 'string' && /^[0-9a-f]{7,40}$/.test(BUILD) ? ` · build ${BUILD.slice(0, 7)}` : ''}
      </p>
    </Modal>
  );
}
