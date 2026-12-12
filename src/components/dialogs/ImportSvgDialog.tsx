import { useMemo, useRef, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { sanitizeSvgDocument, type SanitizedSvg } from '../../library/custom/svgSanitize';
import { buildSvgSymbol, importedSize } from '../../library/custom/svgImport';
import { saveCustomSymbol } from '../../library/custom/storage';
import { pickFile } from '../../persistence/projectFiles';
import { startPlace } from '../../editor/actions';
import { newId } from '../../utils/id';
import type { PinDef, Representation } from '../../types';
import { Modal } from './Modal';
import { Icon } from '../Icons';

const GRID = 10;
const MAX_FILE = 2 * 1024 * 1024;

export function ImportSvgDialog() {
  const setDialog = useEditor((s) => s.setDialog);
  const showToast = useEditor((s) => s.showToast);
  const [svg, setSvg] = useState<SanitizedSvg | null>(null);
  const [error, setError] = useState('');
  const [width, setWidth] = useState(60);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Custom');
  const [refPrefix, setRefPrefix] = useState('U');
  const [value, setValue] = useState('');
  const [pins, setPins] = useState<PinDef[]>([]);
  const [representation, setRepresentation] = useState<Representation>('schematic');
  const svgRef = useRef<SVGSVGElement>(null);
  const close = () => setDialog(null);

  const choose = async () => {
    const f = await pickFile('.svg,image/svg+xml');
    if (!f) return;
    if (f.size > MAX_FILE) return setError('SVG file is too large (max 2 MB).');
    try {
      const s = sanitizeSvgDocument(await f.text(), `${newId('i')}-`);
      setSvg(s);
      setError('');
      setPins([]);
      const base = f.name.replace(/\.svg$/i, '');
      setName((n) => n || base);
      setValue((v) => v || base);
      setWidth(Math.max(20, Math.min(120, Math.round(s.viewBox.w / GRID) * GRID)));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const sym = useMemo(
    () => (svg ? buildSvgSymbol({ svg, width, name, category, refPrefix, defaultValue: value, pins, representation }) : null),
    [svg, width, name, category, refPrefix, value, pins, representation],
  );
  const size = svg ? importedSize(svg, width) : { w: 0, h: 0 };
  const half = { w: Math.ceil(size.w / 2 / GRID) * GRID + 2 * GRID, h: Math.ceil(size.h / 2 / GRID) * GRID + 2 * GRID };

  const onPreviewClick = (e: React.MouseEvent) => {
    const el = svgRef.current;
    const m = el?.getScreenCTM();
    if (!el || !m) return;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const x = Math.round(p.x / GRID) * GRID;
    const y = Math.round(p.y / GRID) * GRID;
    const existing = pins.find((q) => q.x === x && q.y === y);
    if (existing) setPins(pins.filter((q) => q !== existing));
    else setPins([...pins, { id: String(pins.length + 1), x, y }]);
  };

  const save = async (place: boolean) => {
    if (!sym) return;
    await saveCustomSymbol({ ...sym, pins: pins.map((p, i) => ({ ...p, id: String(i + 1) })) });
    showToast(`Saved "${sym.name}" to your library`);
    close();
    if (place) startPlace(sym.id);
  };

  return (
    <Modal
      title="Import SVG Symbol"
      onClose={close}
      width={680}
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn" disabled={!sym} onClick={() => void save(false)}>
            Save to library
          </button>
          <button className="btn-primary" disabled={!sym} onClick={() => void save(true)}>
            Save &amp; place
          </button>
        </>
      }
    >
      <div className="flex gap-4">
        <div className="w-56 shrink-0 space-y-3">
          <button className="btn w-full" onClick={() => void choose()}>
            <Icon.Upload /> {svg ? 'Choose another SVG…' : 'Choose SVG file…'}
          </button>
          {error && <p className="text-[12px] text-red-600">{error}</p>}
          <div>
            <span className="label">Width: {width}</span>
            <input type="range" min={20} max={300} step={10} value={width} onChange={(e) => setWidth(Number(e.target.value))} className="w-full" disabled={!svg} />
          </div>
          <div>
            <label className="label">Name</label>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label className="label">Category</label>
            <input className="input" value={category} onChange={(e) => setCategory(e.target.value)} />
          </div>
          <div>
            <label className="label">Type</label>
            <select className="input" value={representation} onChange={(e) => setRepresentation(e.target.value as Representation)} data-testid="import-representation">
              <option value="schematic">Schematic symbol</option>
              <option value="illustration">Illustration (full colour)</option>
              <option value="block">Block / module</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label">Ref prefix</label>
              <input className="input" value={refPrefix} onChange={(e) => setRefPrefix(e.target.value.replace(/[^\w#]/g, ''))} />
            </div>
            <div>
              <label className="label">Value</label>
              <input className="input" value={value} onChange={(e) => setValue(e.target.value)} />
            </div>
          </div>
          <p className="text-[11.5px] leading-snug text-slate-500">
            Click the preview to add anchor points (wire connection points); click an anchor to remove it. Scripts, event handlers and external
            references are removed on import.
          </p>
        </div>
        <div className="flex min-h-72 flex-1 items-center justify-center rounded-md border border-slate-200 bg-white">
          {svg && sym ? (
            <svg
              ref={svgRef}
              viewBox={`${-half.w} ${-half.h} ${half.w * 2} ${half.h * 2}`}
              className="h-72 w-full cursor-crosshair"
              onClick={onPreviewClick}
            >
              <defs>
                <pattern id="imp-grid" width={GRID} height={GRID} patternUnits="userSpaceOnUse" x={-half.w} y={-half.h}>
                  <circle cx={0} cy={0} r={0.6} fill="#cbd5e1" />
                </pattern>
              </defs>
              <rect x={-half.w} y={-half.h} width={half.w * 2} height={half.h * 2} fill="url(#imp-grid)" />
              <rect x={-size.w / 2} y={-size.h / 2} width={size.w} height={size.h} fill="none" stroke="#e2e8f0" strokeDasharray="2 2" strokeWidth={0.5} />
              <g color="#000" fill="none" stroke="currentColor" strokeWidth={1.5} dangerouslySetInnerHTML={{ __html: sym.body }} />
              {pins.map((p) => (
                <g key={`${p.x},${p.y}`}>
                  <circle cx={p.x} cy={p.y} r={3} fill="#16a34a" fillOpacity={0.25} stroke="#16a34a" strokeWidth={1} />
                </g>
              ))}
            </svg>
          ) : (
            <p className="text-slate-400">No SVG selected</p>
          )}
        </div>
      </div>
    </Modal>
  );
}
