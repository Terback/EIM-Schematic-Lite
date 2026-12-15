import { useEditor } from '../../store/editorStore';
import { applyRefresh } from '../../editor/bom/bomActions';
import { Modal } from './Modal';

/** Refresh BOM would change cells edited by hand: replace them, keep them, or cancel. */
export function BomRefreshDialog({ id, conflicts }: { id: string; conflicts: number }) {
  const setDialog = useEditor((s) => s.setDialog);
  const run = (keep: boolean) => {
    setDialog(null);
    applyRefresh(id, keep);
  };
  return (
    <Modal
      title="Refresh BOM"
      onClose={() => setDialog(null)}
      footer={
        <>
          <button className="btn" onClick={() => setDialog(null)} data-testid="bom-refresh-cancel">
            Cancel
          </button>
          <button className="btn" onClick={() => run(true)} data-testid="bom-refresh-keep">
            Keep my edits
          </button>
          <button className="btn-primary" onClick={() => run(false)} data-testid="bom-refresh-replace">
            Replace edits
          </button>
        </>
      }
    >
      <p className="text-[13px] leading-snug text-slate-700" data-testid="bom-refresh-text">
        {conflicts} cell{conflicts === 1 ? ' you edited by hand has' : 's you edited by hand have'} a new value from the source components.
        Replace {conflicts === 1 ? 'it' : 'them'} with the generated value, or keep your edit{conflicts === 1 ? '' : 's'}? Everything else is
        refreshed either way; rows and columns you added are kept.
      </p>
    </Modal>
  );
}
