import { useState } from 'react';
import { useEditor } from '../../store/editorStore';
import { MAX_SCALE, MIN_SCALE, normScale, scaleComponents, swapSymbol, updateComponent } from '../../editor/tools/docOps';
import { BATTERY_PACKS, batteryPackOf, DIP_PIN_COUNTS, dipSymbolId, isAttachable, isBreadboard, mountPinIndices } from '../../library/breadboard';
import { DUAL_UNIT_PINS, IC_UNITS, icRefOf, icRepresentations, icSymbolIds } from '../../library/ics/devices';
import { resistorBands } from '../../library/breadboard/resistorCode';
import { isIcSymbol } from '../../library/custom/icGenerator';
import { Modal } from './Modal';
import { ColorPicker, LED_COLORS } from '../ColorPicker';
import { InstrumentFields } from './InstrumentFields';
import { MEGO_RANGE_ERROR, MEGO_MAX_V, configErrors, hasPhysicalConfig, physicalConfig, resolveConfig, storedConfig, type ResolvedConfig } from '../../editor/instruments';
import type { InstrumentConfig } from '../../types';
import { hasCustomLeads, hasLeads } from '../../editor/geometry/leads';
import { resetLeadsOf, startPlace, toggleLeadEdit } from '../../editor/actions';
import { HeaderFields, type HeaderDraft } from './HeaderFields';
import { headerShape, headerSymbolId, headerValue, parsePinNames, removedHeaderPins } from '../../library/builtin/pinHeader';
import { pinWorldPositions } from '../../editor/geometry/bounds';
import { samePoint } from '../../editor/geometry/snap';
import { simBindingOf } from '../../sim/models/compile';
import { storedWave, waveSummary, WAVE_MODELS } from '../../sim/models/waves';
import { readWaveDraft, waveDraftOf, WaveFields, type WaveDraft } from '../../sim/ui/WaveFields';

/** E / double-click: compact component property editor. */
export function PropertiesDialog({ id }: { id: string }) {
  const commit = useEditor((s) => s.commit);
  const setDocTransient = useEditor((s) => s.setDocTransient);
  const setDialog = useEditor((s) => s.setDialog);
  const getSym = useEditor((s) => s.getSym);
  // The document as it was when the dialog opened: colour changes preview live on top of it.
  const [doc] = useState(() => useEditor.getState().doc);
  const c = doc.components.find((x) => x.id === id);
  const [ref, setRef] = useState(c?.ref ?? '');
  const [value, setValue] = useState(c?.value ?? '');
  const [name, setName] = useState(c?.name ?? '');
  const [showRef, setShowRef] = useState(c?.showRef ?? true);
  const [showValue, setShowValue] = useState(c?.showValue ?? true);
  const [resetLabels, setResetLabels] = useState(false);
  const [color, setColorState] = useState<string | undefined>(c?.color);
  const [showProduct, setShowProduct] = useState(!!c?.showProduct);
  const [sizePct, setSizePct] = useState(Math.round((c?.scale ?? 1) * 100));
  const [cfg, setCfgState] = useState<ResolvedConfig>(() => resolveConfig(c?.config, c ? getSym(c.symbolId) : undefined));
  const [voltageText, setVoltageText] = useState(() => String(resolveConfig(c?.config).outputVoltage));
  /** MEGO: the range message shows once the field is left or OK is tried (not while typing "1" of "12"). */
  const [voltageReveal, setVoltageReveal] = useState(false);
  const [dipPins, setDipPinsState] = useState<number | undefined>(() => (c ? getSym(c.symbolId).physical?.dipPins : undefined));
  const [attachTo, setAttachTo] = useState('');
  /** Battery pack: the configuration (= symbol id) chosen in the dialog. */
  const [battery, setBatteryState] = useState<string | undefined>(() => (c ? batteryPackOf(c.symbolId)?.id : undefined));
  // Dedicated ICs (src/library/ics): the representation (schematic symbol / amplifier A or B,
  // functional block, DIP-8 package) as the symbol id to use. Pin ids are package pins: wires kept.
  const [icSym, setIcSymState] = useState<string | null>(() => (c && icRefOf(c.symbolId) ? c.symbolId.replace(/--earlier(-\d+)?$/, '') : null));
  // v0.9.9 Pin Header / Connector settings (also offered on the old Connector / Pin Header 1x4).
  const [hdr, setHdrState] = useState<HeaderDraft | null>(() => {
    const hs = c ? getSym(c.symbolId) : undefined;
    const shape = hs && headerShape(hs);
    return shape ? { ...shape, names: c?.config?.pinNames ?? [], numbers: hs.header ? (c?.config?.showPinNumbers ?? true) : false } : null;
  });
  // V2: waveform voltage sources (simulation settings, document data).
  const [waveDraft, setWaveDraft] = useState<WaveDraft | null>(() => {
    const ws = c ? WAVE_MODELS[simBindingOf(getSym(c.symbolId))?.model ?? ''] : undefined;
    return ws ? waveDraftOf(ws, c?.config?.wave) : null;
  });
  if (!c) return null;
  const sym = getSym(c.symbolId);
  const waveShape = WAVE_MODELS[simBindingOf(sym)?.model ?? ''];
  const waveRead = waveShape && waveDraft ? readWaveDraft(waveShape, waveDraft) : null;
  const waveErrors = waveRead && !waveRead.ok ? waveRead.errors : [];
  /** Config with the edited waveform; the value text follows it while it is the automatic summary. */
  const wavePatch = () => {
    if (!waveShape || !waveRead?.ok) return {};
    const { wave: _old, ...rest } = c.config ?? {};
    const wave = storedWave(waveShape, waveRead.wave);
    const config = wave ? { ...rest, wave } : Object.keys(rest).length ? rest : undefined;
    const auto = value === waveSummary(waveShape, c.config?.wave) || value.trim() === '';
    return { config, ...(auto ? { value: waveSummary(waveShape, wave) } : {}) };
  };
  // Breadboards and parts inserted into one keep their physical size (holes and pins must align).
  const sizeLocked = isBreadboard(sym) || !!c.mount?.hole;
  const board = c.mount ? doc.components.find((b) => b.id === c.mount!.board) : undefined;
  // Product illustrations (development boards, modules, MEGO Dual) can be attached to a
  // breadboard explicitly, and an explicit attachment can move to another board.
  const allBoards = isAttachable(sym) ? doc.components.filter((b) => b.id !== c.id && isBreadboard(getSym(b.symbolId))) : [];
  const breadboards = c.mount ? [] : allBoards;
  const attachTarget = breadboards.some((b) => b.id === attachTo) ? attachTo : breadboards[0]?.id;
  const otherBoards = c.mount && !c.mount.hole ? allBoards.filter((b) => b.id !== c.mount!.board) : [];
  const changeTarget = otherBoards.some((b) => b.id === attachTo) ? attachTo : otherBoards[0]?.id;
  const boardName = (b: { ref: string; symbolId: string }) => b.ref || getSym(b.symbolId).name;
  // The footprint pin whose hole is recorded (pin 1, or the first pin of the insertion footprint).
  const firstMountPin = sym.pins[mountPinIndices(sym)[0]];
  const firstMountName = sym.instrument?.mountPins?.length ? firstMountPin?.name || firstMountPin?.id || 'pin 1' : 'pin 1';
  const inst = sym.instrument?.type ?? null;
  const original = resolveConfig(c.config, sym);
  const errors = inst ? configErrors(inst, cfg, original) : [];
  // Above the maximum or below zero, more typing cannot make the value valid: that message shows
  // at once. Below 3 V it waits ("1" may become "12") until the field is left or OK is tried.
  const shownErrors = errors.filter((e) => e !== MEGO_RANGE_ERROR || voltageReveal || cfg.outputVoltage > MEGO_MAX_V || cfg.outputVoltage < 0);
  /** Breadboard parts with settings: slide switch knob, MOSFET pin letters. */
  const physCfg = !inst && hasPhysicalConfig(sym);
  /** The instance settings to store, or undefined while the draft is invalid / has no settings. */
  const configFor = (d: ResolvedConfig): InstrumentConfig | undefined =>
    inst ? (!configErrors(inst, d, original).length ? storedConfig(inst, d) : undefined) : physCfg ? physicalConfig(sym, d) : undefined;
  /** The header variant to switch to, or null to keep the current symbol. */
  const headerTarget = (h: HeaderDraft): string | null => {
    const shape = headerShape(sym)!;
    const changed = h.rows !== shape.rows || h.perRow !== shape.perRow;
    if (sym.header) return changed ? headerSymbolId(h.rows, h.perRow) : null;
    // Old Connector / Pin Header: becomes the configurable header once anything is changed.
    return changed || h.numbers || !!parsePinNames(h.names) ? headerSymbolId(h.rows, h.perRow) : null;
  };
  /** The header settings to store (pin names, hidden pin numbers). */
  const headerConfig = (h: HeaderDraft): InstrumentConfig | undefined => {
    if (!sym.header && !headerTarget(h)) return c.config;
    const names = parsePinNames(h.names);
    const out: InstrumentConfig = { ...(h.numbers ? {} : { showPinNumbers: false }), ...(names ? { pinNames: names } : {}) };
    return Object.keys(out).length ? out : undefined;
  };
  /** Base document with the dialog's size applied (wires follow the moved pins). */
  const sized = (pct: number, pins = dipPins, h = hdr, bat = battery, ic = icSym) => {
    // Generic DIP: another pin count is another variant of the same package (pins keep their ids).
    let d = pins && pins !== sym.physical?.dipPins ? swapSymbol(doc, [id], getSym(dipSymbolId(pins)), getSym) : doc;
    // Battery pack: every configuration has the same two lead pins, so wires and lead tips stay.
    if (bat && bat !== batteryPackOf(sym.id)?.id) d = swapSymbol(d, [id], getSym(bat), getSym);
    // Dedicated IC: another representation of the same device (or the other amplifier's unit,
    // whose + / − / out pins are the other numbers). The package pins keep their wires.
    if (ic && ic !== sym.id.replace(/--earlier(-\d+)?$/, '')) d = swapSymbol(d, [id], getSym(ic), getSym);
    // Pin Header / Connector: pin ids are the pin numbers, so retained pins keep their wires.
    const hid = h && headerTarget(h);
    if (hid) d = swapSymbol(d, [id], getSym(hid), getSym);
    return normScale(pct / 100) === normScale(c.scale ?? 1) ? d : scaleComponents(d, [id], pct / 100, getSym);
  };
  const setDipPins = (pins: number) => {
    setDipPinsState(pins);
    let next = sized(Number.isFinite(sizePct) && sizePct > 0 ? sizePct : Math.round((c.scale ?? 1) * 100), pins);
    if (sym.colorBody && color !== c.color) next = updateComponent(next, id, { color });
    setDocTransient(next);
  };
  const setBattery = (bat: string) => {
    const pack = batteryPackOf(bat);
    if (!pack) return;
    setBatteryState(bat);
    setValue(pack.value);
    setDocTransient(updateComponent(sized(Number.isFinite(sizePct) && sizePct > 0 ? sizePct : Math.round((c.scale ?? 1) * 100), dipPins, hdr, bat), id, { value: pack.value }));
  };
  const setIcSym = (target: string) => {
    setIcSymState(target);
    setDocTransient(sized(Number.isFinite(sizePct) && sizePct > 0 ? sizePct : Math.round((c.scale ?? 1) * 100), dipPins, hdr, battery, target));
  };
  const setHdr = (h: HeaderDraft) => {
    if (hdr && value === headerValue(hdr.rows, hdr.perRow)) setValue(headerValue(h.rows, h.perRow));
    setHdrState(h);
    let next = sized(Number.isFinite(sizePct) && sizePct > 0 ? sizePct : Math.round((c.scale ?? 1) * 100), dipPins, h);
    next = updateComponent(next, id, { config: headerConfig(h) });
    setDocTransient(next);
  };
  /** Pins that would disappear although something is attached to them. */
  const connectedRemoved = (h: HeaderDraft): string[] => {
    const hid = headerTarget(h);
    if (!hid) return [];
    const pos = pinWorldPositions(c, sym);
    return removedHeaderPins(sym, getSym(hid)).filter((pid) => {
      const p = pos[sym.pins.findIndex((q) => q.id === pid)];
      if (!p) return false;
      return (
        doc.wires.some((w) => samePoint(w.a, p) || samePoint(w.b, p)) ||
        doc.texts.some((t) => t.kind === 'label' && samePoint(t, p)) ||
        doc.components.some((o) => o.id !== id && pinWorldPositions(o, getSym(o.symbolId)).some((q) => samePoint(q, p)))
      );
    });
  };
  const restore = () => {
    if (useEditor.getState().doc !== doc) setDocTransient(doc);
  };
  const close = () => {
    restore();
    setDialog(null);
  };
  const preview = (pct: number, col: string | undefined, d: ResolvedConfig = cfg) => {
    let next = sized(pct);
    if (sym.colorBody && col !== c.color) next = updateComponent(next, id, { color: col });
    // Instrument settings preview live; an invalid draft shows the last valid state.
    const conf = configFor(d);
    if (conf || physCfg) next = updateComponent(next, id, { config: conf });
    if (hdr) next = updateComponent(next, id, { config: headerConfig(hdr) });
    setDocTransient(next);
  };
  const setColor = (v: string | undefined) => {
    setColorState(v);
    preview(sizePct, v);
  };
  const setSize = (pct: number) => {
    setSizePct(pct);
    if (Number.isFinite(pct) && pct > 0) preview(pct, color);
  };
  const setCfg = (patch: Partial<ResolvedConfig>) => {
    const d = { ...cfg, ...patch };
    setCfgState(d);
    preview(Number.isFinite(sizePct) && sizePct > 0 ? sizePct : Math.round((c.scale ?? 1) * 100), color, d);
  };
  const onVoltageText = (s: string) => {
    setVoltageText(s);
    // An empty field (being retyped) keeps the last voltage; nothing is reported for it.
    if (s.trim() === '') setCfg({ outputVoltage: original.outputVoltage });
    else setCfg({ outputVoltage: Number(s) });
  };
  const commitPatch = (patch: Partial<typeof c>) => {
    const base = Number.isFinite(sizePct) && sizePct > 0 ? sized(sizePct) : doc;
    const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);
    const changed = base !== doc || Object.entries(patch).some(([k, v]) => !same(c[k as keyof typeof c], v));
    if (changed) commit(updateComponent(base, id, patch), doc);
    else restore();
  };
  const hasCustomLabels = !!(c.refPos || c.valuePos || c.productPos);
  /** Settings equal to what the instance shows already (so OK alone adds no undo step). */
  const unchangedConfig = () =>
    inst ? JSON.stringify(configFor(cfg)) === JSON.stringify(storedConfig(inst, resolveConfig(c.config, sym))) : physCfg && JSON.stringify(configFor(cfg)) === JSON.stringify(physicalConfig(sym, resolveConfig(c.config, sym)));

  const buildPatch = () => ({
    ref: ref.trim(),
    value,
    name: name.trim() || sym.name,
    showRef,
    showValue,
    showProduct: showProduct || undefined,
    ...(sym.colorBody ? { color } : {}),
    ...(inst || physCfg ? { config: unchangedConfig() ? c.config : configFor(cfg) } : {}),
    ...(hdr ? { config: headerConfig(hdr) } : {}),
    ...(resetLabels ? { refPos: undefined, valuePos: undefined, productPos: undefined } : {}),
    ...wavePatch(),
  });

  /** Apply pending field edits, then edit the stretchable leads on the canvas / reset them. */
  const editLeads = () => {
    commitPatch(buildPatch());
    setDialog(null);
    toggleLeadEdit(id);
  };
  const resetAllLeads = () => {
    commitPatch(buildPatch());
    setDialog(null);
    resetLeadsOf([id]);
  };
  const stretched = hasCustomLeads(c, sym) ? Object.keys(c.leads ?? {}).length : 0;

  /** Apply pending field edits, then open the pin editor for this IC. */
  const editPins = () => {
    commitPatch(buildPatch());
    setDialog({ type: 'ic', componentId: id });
  };

  const apply = () => {
    if (waveErrors.length) return;
    if (errors.length) {
      setVoltageReveal(true);
      return;
    }
    const lost = hdr ? connectedRemoved(hdr) : [];
    if (lost.length && !window.confirm(`Pin${lost.length > 1 ? 's' : ''} ${lost.join(', ')} ${lost.length > 1 ? 'are' : 'is'} connected and will be removed.\nWires stay in place but will no longer end on a pin. Continue?`)) return;
    commitPatch(buildPatch());
    setDialog(null);
  };

  const duplicateRef = ref.trim() && doc.components.some((o) => o.id !== id && o.ref === ref.trim() && !sym.isPower);

  return (
    <Modal
      title={`Properties — ${c.ref || sym.name}`}
      onClose={close}
      width={380}
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn-primary" onClick={apply} disabled={shownErrors.length > 0 || waveErrors.length > 0} data-testid="props-ok">
            OK
          </button>
        </>
      }
    >
      <form
        className="grid grid-cols-[1fr_auto] items-end gap-x-3 gap-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <div>
          <label className="label">Reference</label>
          <input className="input" value={ref} onChange={(e) => setRef(e.target.value)} data-testid="props-ref" />
        </div>
        <label className="flex items-center gap-1.5 pb-2 text-[12px] text-slate-600">
          <input type="checkbox" checked={showRef} onChange={(e) => setShowRef(e.target.checked)} /> Show
        </label>
        {battery ? (
          <div>
            <label className="label" htmlFor="props-battery">
              Battery type
            </label>
            <select id="props-battery" className="input" value={battery} onChange={(e) => setBattery(e.target.value)} autoFocus data-testid="props-battery">
              {BATTERY_PACKS.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div>
            <label className="label">{sym.physical?.dipPins || sym.physical?.pinLabels ? 'Top label' : 'Value'}</label>
            <input
              className="input"
              value={value}
              onChange={(e) => setValue(e.target.value)}
              autoFocus
              onFocus={(e) => e.target.select()}
              data-testid="props-value"
            />
          </div>
        )}
        <label className="flex items-center gap-1.5 pb-2 text-[12px] text-slate-600">
          <input type="checkbox" checked={showValue} onChange={(e) => setShowValue(e.target.checked)} /> Show
        </label>
        <div className="col-span-2">
          <label className="label">Component name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {sym.physical?.bands && !resistorBands(value) && (
          <p className="col-span-2 -mt-1 text-[11.5px] text-slate-500" data-testid="props-no-bands">
            No colour bands: four bands cannot show this value exactly.
          </p>
        )}
        {battery && (
          <div className="col-span-2 -mt-1 space-y-1.5 text-[12px] text-slate-600">
            <div>
              Voltage: <span className="font-semibold text-slate-800" data-testid="props-battery-voltage">{batteryPackOf(battery)!.volts.toFixed(1)} V</span>{' '}
              <span className="text-slate-400">(fixed by the battery type; red lead +, black lead −)</span>
            </div>
            <div className="flex items-center justify-between gap-2 rounded border border-sky-100 bg-sky-50 px-2 py-1.5 text-[11.5px] text-sky-800" data-testid="props-battery-mego">
              <span>Need an adjustable voltage? Use EIM MEGO Portable Power Supply.</span>
              <button
                type="button"
                className="shrink-0 rounded border border-sky-300 bg-white px-1.5 py-0.5 text-[11px] font-medium hover:bg-sky-100"
                onClick={() => {
                  apply();
                  startPlace('eim-mego');
                }}
                data-testid="props-add-mego"
              >
                Add MEGO
              </button>
            </div>
          </div>
        )}
        {icSym &&
          (() => {
            const cur = icRefOf(icSym)!;
            const dev = cur.device;
            const reps = icRepresentations(dev);
            const units = icSymbolIds(dev).units;
            return (
              <>
                <div className="col-span-2 flex items-center gap-2">
                  <label className="label mb-0" htmlFor="props-ic-rep">
                    Representation
                  </label>
                  <select
                    id="props-ic-rep"
                    className="input w-64"
                    value={cur.rep === 'unit' ? reps[0].id : icSym}
                    onChange={(e) => setIcSym(e.target.value)}
                    data-testid="props-ic-rep"
                  >
                    {reps.map((r) => (
                      <option key={r.rep} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                  <span className="text-[11.5px] text-slate-500">Same pins and model ({dev.part}).</span>
                </div>
                {cur.rep === 'unit' && units && (
                  <div className="col-span-2 flex items-center gap-2">
                    <label className="label mb-0" htmlFor="props-lm358-unit">
                      Amplifier
                    </label>
                    <select id="props-lm358-unit" className="input w-56" value={cur.unit} onChange={(e) => setIcSym(units[e.target.value as 'A' | 'B'])} data-testid="props-lm358-unit">
                      {IC_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u} (pins {DUAL_UNIT_PINS[u].inp} +, {DUAL_UNIT_PINS[u].inn} −, {DUAL_UNIT_PINS[u].out} out)
                        </option>
                      ))}
                    </select>
                    <span className="text-[11.5px] text-slate-500">
                      Both share {dev.vp} {dev.pins[dev.vp]} and {dev.vn} {dev.pins[dev.vn]}.
                    </span>
                  </div>
                )}
              </>
            );
          })()}
        {sym.physical?.dipPins && /^bb-dip-/.test(sym.id) && (
          <div className="col-span-2 flex items-center gap-2">
            <label className="label mb-0" htmlFor="props-dip-pins">
              Pins
            </label>
            <select id="props-dip-pins" className="input w-24" value={dipPins} onChange={(e) => setDipPins(Number(e.target.value))} data-testid="props-dip-pins">
              {DIP_PIN_COUNTS.map((p) => (
                <option key={p} value={p}>
                  DIP-{p}
                </option>
              ))}
            </select>
            <span className="text-[11.5px] text-slate-500">2.54 mm pitch, 7.62 mm rows. Pin 1 is next to the notch.</span>
          </div>
        )}
        {hdr && <HeaderFields draft={hdr} onChange={setHdr} />}
        {waveShape && waveDraft && <WaveFields shape={waveShape} draft={waveDraft} onChange={setWaveDraft} errors={waveErrors} />}
        {sym.physical?.slider && (
          <div className="col-span-2 flex items-center gap-3 text-[12px] text-slate-600" data-testid="props-switch">
            <span className="label mb-0">Switch position</span>
            {(['left', 'right'] as const).map((pos) => (
              <label key={pos} className="flex items-center gap-1.5">
                <input type="radio" name="props-switch-position" checked={cfg.switchPosition === pos} onChange={() => setCfg({ switchPosition: pos })} data-testid={`props-switch-${pos}`} />
                {pos === 'left' ? 'Left' : 'Right'}
              </label>
            ))}
          </div>
        )}
        {sym.physical?.pinLabels && (
          <label className="col-span-2 flex items-center gap-1.5 text-[12px] text-slate-600">
            <input type="checkbox" checked={cfg.showPinNames} onChange={(e) => setCfg({ showPinNames: e.target.checked })} data-testid="props-pin-letters" />
            Show pin letters ({sym.physical.pinLabels.map((p) => p.text).join(' / ')}; common order, check the datasheet)
          </label>
        )}
        {c.mount && (
          <div className="col-span-2 flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[12px] text-emerald-900" data-testid="props-mounted">
            <span>
              {c.mount.hole
                ? `Inserted in ${board?.ref || 'a breadboard'} (${firstMountName} in ${c.mount.hole}). It moves with the board.`
                : `Attached to ${board?.ref || 'a breadboard'}. It moves with the board until detached.`}
            </span>
            <button
              type="button"
              className="btn"
              onClick={() => {
                commitPatch({ ...buildPatch(), mount: undefined });
                setDialog(null);
              }}
              data-testid="props-detach"
            >
              Detach
            </button>
          </div>
        )}
        {changeTarget && (
          <div className="col-span-2 flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[12px] text-slate-700" data-testid="props-attach-change">
            <span className="flex-1">Attach to another breadboard instead (it stays where it is).</span>
            <select className="input w-28" value={changeTarget} onChange={(e) => setAttachTo(e.target.value)} data-testid="props-attach-change-board">
              {otherBoards.map((b) => (
                <option key={b.id} value={b.id}>
                  {boardName(b)}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              onClick={() => {
                commitPatch({ ...buildPatch(), mount: { board: changeTarget } });
                setDialog(null);
              }}
              data-testid="props-attach-change-go"
            >
              Change
            </button>
          </div>
        )}
        {attachTarget && (
          <div className="col-span-2 flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[12px] text-slate-700" data-testid="props-attach">
            <span className="flex-1">Attach to a breadboard so it moves with the board (optional).</span>
            <select className="input w-28" value={attachTarget} onChange={(e) => setAttachTo(e.target.value)} data-testid="props-attach-board">
              {breadboards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.ref || getSym(b.symbolId).name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              onClick={() => {
                commitPatch({ ...buildPatch(), mount: { board: attachTarget } });
                setDialog(null);
              }}
              data-testid="props-attach-go"
            >
              Attach
            </button>
          </div>
        )}
        <div className="col-span-2 flex items-end gap-2">
          <div className="w-28">
            <label className="label">Size (%)</label>
            <input
              type="number"
              className="input"
              min={MIN_SCALE * 100}
              max={MAX_SCALE * 100}
              step={5}
              value={Number.isFinite(sizePct) ? sizePct : ''}
              onChange={(e) => setSize(e.target.valueAsNumber)}
              disabled={sizeLocked}
              data-testid="props-size"
            />
          </div>
          {sizePct !== 100 && !sizeLocked && (
            <button type="button" className="btn mb-px" onClick={() => setSize(100)} data-testid="props-size-reset">
              Reset 100%
            </button>
          )}
          <span className="pb-2 text-[11.5px] text-slate-500" data-testid="props-size-note">
            {isBreadboard(sym)
              ? 'Breadboards keep the 2.54 mm hole pitch.'
              : c.mount?.hole
                ? 'Fixed while inserted in a breadboard (detach to resize).'
                : 'Aspect ratio kept; wires follow the pins.'}
          </span>
        </div>
        {inst && (
          <div className="col-span-2">
            <label className="label" htmlFor="props-opacity">
              Opacity (%)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Number.isFinite(cfg.opacity) ? cfg.opacity : 100}
                onChange={(e) => setCfg({ opacity: e.target.valueAsNumber })}
                className="flex-1"
                aria-label="Opacity slider"
                data-testid="props-opacity-slider"
              />
              <input
                id="props-opacity"
                type="number"
                className="input w-20"
                min={0}
                max={100}
                step={1}
                value={Number.isFinite(cfg.opacity) ? cfg.opacity : ''}
                onChange={(e) => setCfg({ opacity: e.target.valueAsNumber })}
                data-testid="props-opacity"
              />
            </div>
            <p className="mt-1 text-[11.5px] text-slate-500">
              {inst === 'board'
                ? 'Fades the board artwork; pins, pin labels, wires and labels stay visible.'
                : 'Fades the product illustration; terminals, wires and labels stay visible.'}
            </p>
          </div>
        )}
        <label className="col-span-2 flex items-center gap-1.5 text-[12px] text-slate-600">
          <input type="checkbox" checked={showProduct} onChange={(e) => setShowProduct(e.target.checked)} data-testid="props-show-product" />
          Show product label <span className="text-slate-400">({sym.product || name || sym.name})</span>
        </label>
        {inst === 'board' && (
          <div className="col-span-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-slate-600" data-testid="board-pin-labels">
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={cfg.showPinNames} onChange={(e) => setCfg({ showPinNames: e.target.checked })} data-testid="props-pin-names" />
              Show pin names
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={cfg.showPinNumbers} onChange={(e) => setCfg({ showPinNumbers: e.target.checked })} data-testid="props-pin-numbers" />
              Show pin numbers
            </label>
          </div>
        )}
        {inst && inst !== 'board' && inst !== 'module' && (
          <InstrumentFields
            type={inst}
            cfg={cfg}
            voltageText={voltageText}
            onVoltageText={onVoltageText}
            onVoltageBlur={() => setVoltageReveal(true)}
            onChange={setCfg}
          />
        )}
        {shownErrors.length > 0 && (
          <ul className="col-span-2 -mt-1 list-disc pl-4 text-[11.5px] text-red-600" data-testid="inst-errors">
            {shownErrors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        {sym.colorBody && (
          <div className="col-span-2">
            <label className="label">LED colour</label>
            <ColorPicker value={color} onChange={setColor} presets={LED_COLORS} />
          </div>
        )}
        {isIcSymbol(sym) && !inst && (
          <div className="col-span-2 flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-[12px] text-slate-600">
            <span>{sym.pins.length} pins</span>
            <button type="button" className="btn" onClick={editPins} data-testid="props-edit-pins">
              Edit pins…
            </button>
          </div>
        )}
        {hasLeads(sym) && (
          <div className="col-span-2 flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-[12px] text-slate-600" data-testid="props-leads">
            <span>{stretched ? `Leads: ${stretched} stretched` : 'Leads: as designed'}</span>
            <span className="flex gap-1.5">
              {stretched > 0 && (
                <button type="button" className="btn" onClick={resetAllLeads} data-testid="props-reset-leads">
                  Reset leads
                </button>
              )}
              <button type="button" className="btn" onClick={editLeads} data-testid="props-edit-leads" title="Drag the lead tips on the canvas (B)">
                Edit leads
              </button>
            </span>
          </div>
        )}
        {duplicateRef &&<p className="col-span-2 -mt-1 text-[11.5px] text-amber-700">Another component already uses {ref.trim()}.</p>}
        <div className="col-span-2 flex items-center justify-between text-[11.5px] text-slate-500">
          <span>Tip: drag a label on the canvas to reposition it.</span>
          {hasCustomLabels && (
            <label className="flex items-center gap-1.5 text-slate-600">
              <input type="checkbox" checked={resetLabels} onChange={(e) => setResetLabels(e.target.checked)} /> Reset label positions
            </label>
          )}
        </div>
        <button type="submit" className="hidden" />
      </form>
    </Modal>
  );
}
