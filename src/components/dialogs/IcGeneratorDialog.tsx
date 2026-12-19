import { useMemo, useState } from 'react';
import { useEditor } from '../../store/editorStore';
import {
  generateIcSymbol,
  groupBySide,
  icSpecFromSymbol,
  parseBulkPins,
  PIN_SIDES,
  type IcPinSpec,
  type PinSide,
} from '../../library/custom/icGenerator';
import { saveCustomSymbol } from '../../library/custom/storage';
import { startPlace } from '../../editor/actions';
import { swapSymbol } from '../../editor/tools/docOps';
import { newId } from '../../utils/id';
import { SymbolPreview } from '../SymbolPreview';
import { Modal } from './Modal';
import { Icon } from '../Icons';

type Pin = IcPinSpec & { id: string };

const withId = (p: IcPinSpec): Pin => ({ ...p, id: p.id ?? newId('p') });

const EXAMPLE: Pin[] = [
  { number: '3', name: 'SDA', side: 'left' },
  { number: '4', name: 'SCL', side: 'left' },
  { number: '5', name: 'OUT', side: 'right' },
  { number: '1', name: 'VCC', side: 'top' },
  { number: '2', name: 'GND', side: 'bottom' },
].map((p) => withId(p as IcPinSpec));

const SIDE_LABEL: Record<PinSide, string> = { left: 'Left', right: 'Right', top: 'Top', bottom: 'Bottom' };

/**
 * Generate rectangular IC / module symbols (microcontrollers, sensors, dev boards).
 * With `componentId`, edits the pin configuration of a placed instance.
 */
export function IcGeneratorDialog({ componentId }: { componentId?: string }) {
  const setDialog = useEditor((s) => s.setDialog);
  const showToast = useEditor((s) => s.showToast);
  const doc = useEditor((s) => s.doc);
  const getSym = useEditor((s) => s.getSym);
  const customLibrary = useEditor((s) => s.customLibrary);
  const commit = useEditor((s) => s.commit);

  const comp = componentId ? doc.components.find((c) => c.id === componentId) : undefined;
  const origSym = comp ? getSym(comp.symbolId) : undefined;
  const initial = useMemo(() => (origSym ? icSpecFromSymbol(origSym) : null), [origSym]);

  const [name, setName] = useState(initial?.name ?? 'My Module');
  const [refPrefix, setRefPrefix] = useState(initial?.refPrefix ?? 'U');
  const [pins, setPinsRaw] = useState<Pin[]>(() => groupBySide((initial?.pins ?? EXAMPLE).map(withId)));
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkText, setBulkText] = useState('');
  const [bulkSide, setBulkSide] = useState<PinSide>('left');
  const [bulkReplace, setBulkReplace] = useState(false);
  const [updateLibrary, setUpdateLibrary] = useState(false);
  const [alsoSave, setAlsoSave] = useState(false);
  const close = () => setDialog(null);

  const setPins = (p: Pin[]) => setPinsRaw(groupBySide(p));
  const inLibrary = !!(origSym && customLibrary[origSym.id]);
  const sharedCount = origSym ? doc.components.filter((c) => c.symbolId === origSym.id).length : 0;

  const sym = useMemo(
    () => generateIcSymbol({ id: 'ic_preview', name: name || 'Module', refPrefix, pins, category: 'Custom' }),
    [name, refPrefix, pins],
  );

  const update = (id: string, p: Partial<Pin>) => setPins(pins.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const nextNumber = () => String(Math.max(0, ...pins.map((p) => parseInt(p.number, 10) || 0)) + 1);
  const addPin = () => setPins([...pins, { id: newId('p'), number: nextNumber(), name: '', side: pins[pins.length - 1]?.side ?? 'left' }]);
  const duplicatePin = (i: number) => {
    const copy = { ...pins[i], id: newId('p'), number: nextNumber() };
    setPins([...pins.slice(0, i + 1), copy, ...pins.slice(i + 1)]);
  };
  const removePin = (id: string) => setPins(pins.filter((p) => p.id !== id));
  /** Move a pin up/down within its side. */
  const move = (i: number, dir: -1 | 1) => {
    let j = i + dir;
    while (j >= 0 && j < pins.length && pins[j].side !== pins[i].side) j += dir;
    if (j < 0 || j >= pins.length) return;
    const next = [...pins];
    [next[i], next[j]] = [next[j], next[i]];
    setPins(next);
  };
  /** Set a pin's 1-based display order within its side. */
  const setOrder = (id: string, order: number) => {
    const pin = pins.find((p) => p.id === id)!;
    const same = pins.filter((p) => p.side === pin.side && p.id !== id);
    const pos = Math.max(0, Math.min(same.length, Math.round(order) - 1));
    same.splice(pos, 0, pin);
    setPins([...pins.filter((p) => p.side !== pin.side), ...same]);
  };
  const orderOf = (i: number) => pins.slice(0, i + 1).filter((p) => p.side === pins[i].side).length;
  const changeSide = (id: string, side: PinSide) => {
    // A pin moved to another side goes to the end of that side.
    const pin = { ...pins.find((p) => p.id === id)!, side };
    setPins([...pins.filter((p) => p.id !== id), pin]);
  };
  const bulkAdd = () => {
    const added = parseBulkPins(bulkText, bulkSide, bulkReplace ? [] : pins).map(withId);
    if (!added.length) return;
    setPins(bulkReplace ? added : [...pins, ...added]);
    setBulkText('');
    setBulkOpen(false);
    showToast(`Added ${added.length} pin${added.length > 1 ? 's' : ''}`);
  };

  const dupNumbers = useMemo(() => {
    const seen = new Map<string, number>();
    for (const p of pins) if (p.number.trim()) seen.set(p.number.trim(), (seen.get(p.number.trim()) ?? 0) + 1);
    return [...seen].filter(([, n]) => n > 1).map(([k]) => k);
  }, [pins]);
  const counts = PIN_SIDES.map((s) => `${SIDE_LABEL[s][0]} ${pins.filter((p) => p.side === s).length}`).join(' · ');

  const spec = (id: string) => ({
    id,
    name: name.trim() || 'Module',
    refPrefix: refPrefix || 'U',
    pins,
    category: 'Custom',
    // A Block Diagram edited here keeps its white body.
    ...(initial?.fill ? { fill: true } : {}),
  });

  const saveNew = async (place: boolean) => {
    const def = generateIcSymbol(spec(newId('ic')));
    await saveCustomSymbol(def);
    showToast(`Saved "${def.name}" to your library`);
    close();
    if (place) startPlace(def.id);
  };

  const applyToInstance = async () => {
    if (!comp || !origSym) return;
    // Nothing edited: keep the part's own definition (a Standard Library IC keeps its identity and
    // its V2 simulation model; replacing it by an identical custom IC would lose both).
    const same = generateIcSymbol(spec(origSym.id));
    const key = (s: { pins: { id: string; x: number; y: number; name?: string }[] }) => JSON.stringify(s.pins.map((p) => [p.id, p.x, p.y, p.name ?? '']));
    if (same.name === origSym.name && same.refPrefix === origSym.refPrefix && key(same) === key(origSym)) {
      close();
      return;
    }
    if (updateLibrary && inLibrary) {
      // Same id: every instance using this library symbol is updated.
      const def = { ...generateIcSymbol(spec(origSym.id)), category: origSym.category };
      const ids = doc.components.filter((c) => c.symbolId === origSym.id).map((c) => c.id);
      commit(swapSymbol(doc, ids, def, getSym));
      await saveCustomSymbol(def);
      showToast(`Updated "${def.name}" in your library`);
    } else {
      const def = generateIcSymbol(spec(newId('ic')));
      commit(swapSymbol(doc, [comp.id], def, getSym));
      if (alsoSave) {
        await saveCustomSymbol(def);
        showToast(`Saved "${def.name}" to your library`);
      }
    }
    close();
  };

  const footer = comp ? (
    <>
      <div className="mr-auto flex flex-col gap-1 text-[12px] text-slate-600">
        {inLibrary && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={updateLibrary} onChange={(e) => setUpdateLibrary(e.target.checked)} />
            Update library symbol{sharedCount > 1 ? ` (all ${sharedCount} instances)` : ''}
          </label>
        )}
        {!updateLibrary && (
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={alsoSave} onChange={(e) => setAlsoSave(e.target.checked)} />
            Also save as a new library symbol
          </label>
        )}
      </div>
      <button className="btn" onClick={close}>
        Cancel
      </button>
      <button className="btn-primary" disabled={!pins.length} onClick={() => void applyToInstance()} data-testid="ic-apply">
        Apply
      </button>
    </>
  ) : (
    <>
      <button className="btn" onClick={close}>
        Cancel
      </button>
      <button className="btn" disabled={!pins.length} onClick={() => void saveNew(false)}>
        Save to library
      </button>
      <button className="btn-primary" disabled={!pins.length} onClick={() => void saveNew(true)} data-testid="ic-save-place">
        Save &amp; place
      </button>
    </>
  );

  return (
    <Modal title={comp ? `Edit pins — ${comp.ref || name}` : 'IC / Module Generator'} onClose={close} width={860} footer={footer}>
      <div className="flex gap-4">
        <div className="flex w-[460px] shrink-0 flex-col">
          <div className="mb-3 grid grid-cols-[1fr_90px] gap-2">
            <div>
              <label className="label">Component name</label>
              <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div>
              <label className="label">Ref prefix</label>
              <input className="input" value={refPrefix} onChange={(e) => setRefPrefix(e.target.value.replace(/[^\w#]/g, ''))} />
            </div>
          </div>
          <div className="grid grid-cols-[50px_60px_1fr_84px_74px] gap-1 px-0.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <span title="Display order within the side">Order</span>
            <span>Pin #</span>
            <span>Name</span>
            <span>Side</span>
            <span />
          </div>
          <div className="max-h-72 space-y-1 overflow-y-auto pr-1" data-testid="ic-pins">
            {pins.map((p, i) => {
              const firstOfSide = i === 0 || pins[i - 1].side !== p.side;
              return (
                <div key={p.id} className={firstOfSide && i > 0 ? 'border-t border-slate-200 pt-1' : ''}>
                  <div className="grid grid-cols-[50px_60px_1fr_84px_74px] gap-1">
                    <input
                      className="input px-1.5 py-1 tabular-nums"
                      type="number"
                      min={1}
                      value={orderOf(i)}
                      onChange={(e) => e.target.value && setOrder(p.id, Number(e.target.value))}
                      title="Display order within this side"
                    />
                    <input className="input px-1.5 py-1" value={p.number} onChange={(e) => update(p.id, { number: e.target.value })} aria-label="Pin number" />
                    <input className="input px-1.5 py-1" value={p.name} onChange={(e) => update(p.id, { name: e.target.value })} aria-label="Pin name" />
                    <select className="input px-1 py-1" value={p.side} onChange={(e) => changeSide(p.id, e.target.value as PinSide)}>
                      {PIN_SIDES.map((s) => (
                        <option key={s} value={s}>
                          {SIDE_LABEL[s]}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center text-slate-400">
                      <button className="rounded px-0.5 hover:bg-slate-100 hover:text-slate-700" onClick={() => move(i, -1)} title="Move up">
                        ▲
                      </button>
                      <button className="rounded px-0.5 hover:bg-slate-100 hover:text-slate-700" onClick={() => move(i, 1)} title="Move down">
                        ▼
                      </button>
                      <button className="rounded px-0.5 hover:bg-slate-100 hover:text-slate-700" onClick={() => duplicatePin(i)} title="Duplicate pin">
                        ⧉
                      </button>
                      <button className="rounded hover:bg-red-50 hover:text-red-600" onClick={() => removePin(p.id)} title="Delete pin">
                        <Icon.Trash />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-2 flex items-center gap-2">
            <button className="btn" onClick={addPin}>
              <Icon.Plus /> Add pin
            </button>
            <button className="btn" onClick={() => setBulkOpen((v) => !v)} data-testid="ic-bulk-toggle">
              Bulk add…
            </button>
            <button className="btn" onClick={() => setPins([])}>
              Clear
            </button>
            <span className="ml-auto text-[11.5px] tabular-nums text-slate-500">
              {pins.length} pins · {counts}
            </span>
          </div>
          {bulkOpen && (
            <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 p-2">
              <label className="label">One pin per line: number,name (or just a name)</label>
              <textarea
                className="input h-28 font-mono text-[12px]"
                value={bulkText}
                onChange={(e) => setBulkText(e.target.value)}
                placeholder={'1,3V3\n2,EN\n3,GPIO0\n4,GND'}
                data-testid="ic-bulk-text"
              />
              <div className="mt-1.5 flex items-center gap-2 text-[12px] text-slate-600">
                Add to side
                <select className="input w-auto px-1 py-1" value={bulkSide} onChange={(e) => setBulkSide(e.target.value as PinSide)}>
                  {PIN_SIDES.map((s) => (
                    <option key={s} value={s}>
                      {SIDE_LABEL[s]}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1" title="Remove all current pins first">
                  <input type="checkbox" checked={bulkReplace} onChange={(e) => setBulkReplace(e.target.checked)} />
                  Replace existing
                </label>
                <button className="btn-primary ml-auto" onClick={bulkAdd} disabled={!bulkText.trim()} data-testid="ic-bulk-add">
                  Add pins
                </button>
              </div>
            </div>
          )}
          {dupNumbers.length > 0 && (
            <p className="mt-1.5 text-[11.5px] text-amber-700">Duplicate pin numbers: {dupNumbers.join(', ')}</p>
          )}
          {comp && (
            <p className="mt-1.5 text-[11.5px] text-slate-500">
              Wires stay attached to pins that are kept; wires on deleted pins are left as open ends.
            </p>
          )}
        </div>
        <div className="flex min-h-72 flex-1 items-center justify-center rounded-md border border-slate-200 bg-white p-2">
          {pins.length ? <SymbolPreview sym={sym} size={340} /> : <p className="text-slate-400">Add pins to preview</p>}
        </div>
      </div>
    </Modal>
  );
}
