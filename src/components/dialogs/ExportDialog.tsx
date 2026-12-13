import { useMemo, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { buildExportSvg, exportPng } from '../../export/exporters';
import { THEMES } from '../../editor/renderer/themes';
import { downloadBlob } from '../../persistence/projectFiles';
import { startRegionSelect } from '../../editor/actions';
import { Modal } from './Modal';

type Format = 'png' | 'svg';

const PREFS_KEY = 'schematic-lite:export';
interface ExportPrefs {
  format: Format;
  scale: number;
  background: 'white' | 'transparent';
  padding: number;
}
function loadPrefs(): ExportPrefs {
  const d: ExportPrefs = { format: 'png', scale: 3, background: 'white', padding: 20 };
  try {
    return { ...d, ...(JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Partial<ExportPrefs>) };
  } catch {
    return d;
  }
}

export function ExportDialog() {
  const doc = useEditor((s) => s.doc);
  const themeId = useEditor((s) => s.settings.theme);
  const getSym = useEditor((s) => s.getSym);
  const refImage = useEditor((s) => s.refImage);
  const fileName = useEditor((s) => s.fileName);
  const setDialog = useEditor((s) => s.setDialog);
  const showToast = useEditor((s) => s.showToast);
  const exportRegion = useEditor((s) => s.exportRegion);
  const openedFor = useEditor((s) => (s.dialog?.type === 'export' ? s.dialog.area : undefined));
  // Entire Drawing is the default; Selected Region only when coming back from choosing one.
  const [area, setArea] = useState<'drawing' | 'region'>(openedFor === 'region' && exportRegion ? 'region' : 'drawing');
  const region = area === 'region' ? exportRegion : null;
  const [prefs, setPrefs] = useState(loadPrefs);
  const [includeRef, setIncludeRef] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<ExportPrefs>) => setPrefs((o) => ({ ...o, ...p }));
  const close = () => setDialog(null);

  const opts = useMemo(
    () => ({
      theme: THEMES[themeId],
      getSym,
      background: prefs.background,
      padding: prefs.padding,
      includeRefImage: includeRef,
      refImage,
      region,
    }),
    [themeId, getSym, prefs.background, prefs.padding, includeRef, refImage, region],
  );
  const result = useMemo(() => buildExportSvg(doc, opts), [doc, opts]);
  const previewUrl = useMemo(
    () => (result ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(result.svg)}` : ''),
    [result],
  );

  const base = (fileName ?? 'schematic').replace(/\.schematic\.json$|\.json$/i, '') + (region ? '-region' : '');

  const doExport = async () => {
    if (!result) return;
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    setBusy(true);
    try {
      if (prefs.format === 'svg') {
        downloadBlob(new Blob([result.svg], { type: 'image/svg+xml' }), `${base}.svg`);
      } else {
        const blob = await exportPng(doc, opts, prefs.scale);
        if (!blob) throw new Error('Nothing to export');
        downloadBlob(blob, `${base}${prefs.scale > 1 ? `@${prefs.scale}x` : ''}.png`);
      }
      showToast('Exported');
      close();
    } catch (e) {
      showToast(`Export failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const seg = (active: boolean) =>
    `flex-1 rounded px-2 py-1 text-[12.5px] font-medium ${active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`;

  return (
    <Modal
      title="Export"
      onClose={close}
      width={640}
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn-primary" disabled={!result || busy} onClick={() => void doExport()} data-testid="export-go">
            {busy ? 'Exporting…' : `Export ${prefs.format.toUpperCase()}`}
          </button>
        </>
      }
    >
      <div className="flex gap-4">
        <div className="w-56 shrink-0 space-y-4">
          <div>
            <span className="label">Area</span>
            <div className="flex gap-1 rounded-md bg-slate-100 p-1">
              <button className={seg(area === 'drawing')} onClick={() => setArea('drawing')} data-testid="export-area-drawing">
                Entire drawing
              </button>
              <button
                className={seg(area === 'region')}
                onClick={() => (exportRegion ? setArea('region') : startRegionSelect())}
                data-testid="export-area-region"
              >
                Selected region
              </button>
            </div>
            {area === 'region' && exportRegion && (
              <div className="mt-1.5 flex items-center justify-between text-[11.5px] text-slate-500">
                <span data-testid="export-region-info">
                  {exportRegion.w} × {exportRegion.h} at ({exportRegion.x}, {exportRegion.y})
                </span>
                <button className="text-blue-600 hover:underline" onClick={startRegionSelect} data-testid="export-region-change">
                  Change…
                </button>
              </div>
            )}
          </div>
          <div>
            <span className="label">Format</span>
            <div className="flex gap-1 rounded-md bg-slate-100 p-1">
              <button className={seg(prefs.format === 'png')} onClick={() => set({ format: 'png' })}>
                PNG
              </button>
              <button className={seg(prefs.format === 'svg')} onClick={() => set({ format: 'svg' })}>
                SVG
              </button>
            </div>
          </div>
          {prefs.format === 'png' && (
            <div>
              <span className="label">Resolution</span>
              <div className="flex gap-1 rounded-md bg-slate-100 p-1">
                {[1, 2, 3, 4].map((s) => (
                  <button key={s} className={seg(prefs.scale === s)} onClick={() => set({ scale: s })}>
                    {s}×
                  </button>
                ))}
              </div>
            </div>
          )}
          <div>
            <span className="label">Background</span>
            <div className="flex gap-1 rounded-md bg-slate-100 p-1">
              <button className={seg(prefs.background === 'white')} onClick={() => set({ background: 'white' })}>
                White
              </button>
              <button className={seg(prefs.background === 'transparent')} onClick={() => set({ background: 'transparent' })}>
                Transparent
              </button>
            </div>
          </div>
          <div>
            <span className="label">Padding: {prefs.padding}px</span>
            <input
              type="range"
              min={0}
              max={80}
              step={2}
              value={prefs.padding}
              onChange={(e) => set({ padding: Number(e.target.value) })}
              className="w-full"
            />
          </div>
          {refImage && (
            <label className="flex items-center gap-2 text-[12px] text-slate-600">
              <input type="checkbox" checked={includeRef} onChange={(e) => setIncludeRef(e.target.checked)} />
              Include reference image
            </label>
          )}
          {result && (
            <p className="text-[11.5px] text-slate-500" data-testid="export-output">
              {prefs.format.toUpperCase()} · {area === 'region' ? 'Selected region' : 'Entire drawing'} · Output:{' '}
              {prefs.format === 'png'
                ? `${Math.round(result.width * prefs.scale)} × ${Math.round(result.height * prefs.scale)} px`
                : `${result.width} × ${result.height} (vector)`}
            </p>
          )}
        </div>
        <div
          className="flex min-h-64 flex-1 items-center justify-center rounded-md border border-slate-200 p-3"
          style={{
            backgroundColor: '#fff',
            backgroundImage:
              prefs.background === 'transparent'
                ? 'linear-gradient(45deg,#eef2f6 25%,transparent 25%),linear-gradient(-45deg,#eef2f6 25%,transparent 25%),linear-gradient(45deg,transparent 75%,#eef2f6 75%),linear-gradient(-45deg,transparent 75%,#eef2f6 75%)'
                : undefined,
            backgroundSize: '16px 16px',
            backgroundPosition: '0 0,0 8px,8px -8px,-8px 0',
          }}
        >
          {result ? (
            <img src={previewUrl} alt="Export preview" className="max-h-80 max-w-full border border-dashed border-slate-300" />
          ) : (
            <p className="text-slate-400">The schematic is empty.</p>
          )}
        </div>
      </div>
    </Modal>
  );
}
