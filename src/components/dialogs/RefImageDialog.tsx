import { useEditor } from '../../store/editorStore';
import { pickFile } from '../../persistence/projectFiles';
import { visibleWorldRect } from '../../editor/geometry/view';
import { Modal } from './Modal';
import { Icon } from '../Icons';

const MAX_IMAGE = 8 * 1024 * 1024;

function readDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(f);
  });
}

function imageSize(url: string): Promise<{ w: number; h: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => reject(new Error('Could not read image'));
    img.src = url;
  });
}

/** Reference image for tracing: always drawn behind the schematic, excluded from export by default. */
export function RefImageDialog() {
  const img = useEditor((s) => s.refImage);
  const setRefImage = useEditor((s) => s.setRefImage);
  const setDialog = useEditor((s) => s.setDialog);
  const showToast = useEditor((s) => s.showToast);
  const close = () => setDialog(null);

  const upload = async () => {
    const f = await pickFile('image/png,image/jpeg');
    if (!f) return;
    if (f.size > MAX_IMAGE) return showToast('Image is too large (max 8 MB).');
    try {
      const dataUrl = await readDataUrl(f);
      if (!/^data:image\/(png|jpe?g);base64,/i.test(dataUrl)) throw new Error('Please choose a PNG or JPG image');
      const { w, h } = await imageSize(dataUrl);
      const s = useEditor.getState();
      const vr = visibleWorldRect(s.view, s.viewport.width, s.viewport.height);
      const scale = Math.min((vr.w * 0.7) / w, (vr.h * 0.7) / h);
      setRefImage({
        dataUrl,
        naturalWidth: w,
        naturalHeight: h,
        scale,
        x: vr.x + (vr.w - w * scale) / 2,
        y: vr.y + (vr.h - h * scale) / 2,
        opacity: 0.4,
        locked: false,
        visible: true,
      });
    } catch (e) {
      showToast((e as Error).message);
    }
  };

  const patch = (p: Partial<NonNullable<typeof img>>) => img && setRefImage({ ...img, ...p });

  return (
    <Modal title="Reference Image" onClose={close} width={380} footer={<button className="btn-primary" onClick={close}>Done</button>}>
      {!img ? (
        <div className="space-y-3 text-center">
          <p className="text-slate-500">Import a PNG or JPG schematic to trace over. It stays behind your drawing and is not exported.</p>
          <button className="btn-primary" onClick={() => void upload()}>
            <Icon.Image /> Choose image…
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <span className="label">Opacity: {Math.round(img.opacity * 100)}%</span>
            <input type="range" min={0.05} max={1} step={0.05} value={img.opacity} onChange={(e) => patch({ opacity: Number(e.target.value) })} className="w-full" />
          </div>
          <div>
            <span className="label">Scale: {img.scale.toFixed(2)}×</span>
            <input
              type="range"
              min={-3}
              max={2}
              step={0.01}
              value={Math.log(img.scale)}
              onChange={(e) => {
                // Scale about the image centre.
                const scale = Math.exp(Number(e.target.value));
                const cx = img.x + (img.naturalWidth * img.scale) / 2;
                const cy = img.y + (img.naturalHeight * img.scale) / 2;
                patch({ scale, x: cx - (img.naturalWidth * scale) / 2, y: cy - (img.naturalHeight * scale) / 2 });
              }}
              className="w-full"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label">X</label>
              <input type="number" className="input" value={Math.round(img.x)} onChange={(e) => patch({ x: Number(e.target.value) })} />
            </div>
            <div>
              <label className="label">Y</label>
              <input type="number" className="input" value={Math.round(img.y)} onChange={(e) => patch({ y: Number(e.target.value) })} />
            </div>
          </div>
          <div className="flex gap-4">
            <label className="flex items-center gap-1.5 text-[12px] text-slate-700">
              <input type="checkbox" checked={img.visible} onChange={(e) => patch({ visible: e.target.checked })} /> Visible
            </label>
            <label className="flex items-center gap-1.5 text-[12px] text-slate-700">
              <input type="checkbox" checked={img.locked} onChange={(e) => patch({ locked: e.target.checked })} /> Locked
            </label>
          </div>
          <p className="text-[11.5px] text-slate-500">While unlocked, drag the image on the canvas (where nothing else is) to position it.</p>
          <div className="flex gap-2">
            <button className="btn" onClick={() => void upload()}>
              Replace…
            </button>
            <button className="btn text-red-600" onClick={() => setRefImage(null)}>
              <Icon.Trash /> Remove
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
