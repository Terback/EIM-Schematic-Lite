// V2 Simulation Playback: timing, LED averaging, the edit lock and the engine (no solving).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { advance, baseRate, ledWindow, playRate, rateLabel, MIN_PLAY_SECONDS } from './timing';
import { playbackAllows, playbackLocked, usePlayback } from './lock';
import { pause, play, playBlocker, restart, runSpan, seek, setSpeed, stop } from './playback';
import { playbackSnapshot, pointAt, simulateTran, snapshotAt } from '../transient';
import { circuit, getSym, id } from '../testkit';
import { withSimSetup } from '../setup';
import { useEditor } from '../../store/editorStore';
import { useSim, setCursor, stopSim } from '../ui/simStore';
import { updateComponent } from '../../editor/tools/docOps';
import { updateProbe, toggleProbe } from '../probes';

/** 0 / 5 V square at 1 kHz through 150 Ω into a red LED, 10 ms. */
function blinker() {
  const b = circuit()
    .part('vsource_square', 'V1', '', { config: { wave: { amplitude: 2.5, offset: 2.5, frequency: 1000 } } })
    .part('resistor_us', 'R1', '150')
    .part('led', 'D1', 'Red')
    .net('IN', 'V1.+', 'R1.1')
    .net('A', 'R1.2', 'D1.A')
    .net('GND', 'V1.-', 'D1.K');
  b.doc = withSimSetup(b.doc, { analysis: 'tran', stop: 10e-3 });
  return b;
}

describe('playback timing', () => {
  it('plays short runs slowed down to at least five seconds, long runs in real time', () => {
    expect(baseRate(10e-3)).toBeCloseTo(10e-3 / MIN_PLAY_SECONDS, 12);
    expect(baseRate(20)).toBe(1);
    expect(playRate(10e-3, 2)).toBeCloseTo(4e-3, 12);
    expect(rateLabel(20, 1)).toBe('real time');
    expect(rateLabel(20, 2)).toBe('2× real time');
    expect(rateLabel(10e-3, 1)).toBe('1/500 of real time');
  });

  it('stops at the end without loop, wraps with loop, never jumps after a long pause', () => {
    const o = { start: 0, end: 1, rate: 1, loop: false };
    expect(advance(0.5, 0.1, o)).toEqual({ t: 0.6, ended: false });
    expect(advance(0.95, 0.1, o)).toEqual({ t: 1, ended: true });
    const l = advance(0.95, 0.1, { ...o, loop: true });
    expect(l.ended).toBe(false);
    expect(l.t).toBeCloseTo(0.05, 12);
    // A hidden tab for 10 s advances at most 0.25 s.
    expect(advance(0, 10, o).t).toBe(0.25);
    expect(advance(0.2, -1, o).t).toBe(0.2);
  });

  it('LED window: about one twelfth of a wall second of simulated time', () => {
    expect(ledWindow(10e-3, 1)).toBeCloseTo((10e-3 / 5) / 12, 12);
  });
});

describe('playback snapshot', () => {
  const b = blinker();
  const run = simulateTran(b.doc, getSym);
  const tr = run.tran!;

  it('instantaneous values are the computed ones at the last point ≤ t', () => {
    const t = 2.7e-3;
    const snap = playbackSnapshot(run, t, 0);
    const ref = snapshotAt(run, pointAt(tr, t));
    expect(snap.netV).toEqual(ref.netV);
    expect(snap.parts.get(id('D1'))!.brightness).toBe(ref.parts.get(id('D1'))!.brightness);
  });

  it('a fast blinking LED shows its average over the window, not an aliased on / off state', () => {
    const on = snapshotAt(run, pointAt(tr, 5.25e-3)).parts.get(id('D1'))!.brightness!;
    const off = snapshotAt(run, pointAt(tr, 5.75e-3)).parts.get(id('D1'))!.brightness!;
    expect(on).toBeGreaterThan(0.5);
    expect(off).toBeLessThan(0.01);
    // Four whole periods: the average of a 50 % square.
    const avg = playbackSnapshot(run, 9e-3, 4e-3).parts.get(id('D1'))!.brightness!;
    expect(avg).toBeGreaterThan(on * 0.4);
    expect(avg).toBeLessThan(on * 0.6);
    // The same at the low instant: no flicker between frames.
    const avg2 = playbackSnapshot(run, 8.75e-3, 4e-3).parts.get(id('D1'))!.brightness!;
    expect(Math.abs(avg2 - avg)).toBeLessThan(0.05 * on);
  });
});

describe('playback engine and edit lock', () => {
  let frames: FrameRequestCallback[] = [];
  beforeEach(() => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (f: FrameRequestCallback) => frames.push(f));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const b = blinker();
    const doc = toggleProbe(b.doc, { kind: 'voltage', component: id('D1'), pin: 'A' });
    useEditor.setState({ doc, past: [], future: [] });
    const run = simulateTran(doc, getSym);
    useSim.setState({ running: true, analysis: 'tran', tran: run, result: null, progress: null, docOf: doc, cursorA: null, cursorB: null });
    usePlayback.setState({ mode: 'idle', t: 0, speed: 1, loop: false, suspended: false });
  });
  afterEach(() => {
    stop();
    stopSim();
    vi.unstubAllGlobals();
  });
  const frame = (now: number) => {
    const f = frames.shift();
    f?.(now);
  };

  it('is offered only for a complete, current transient run', () => {
    expect(playBlocker()).toBeNull();
    useSim.setState({ progress: 0.5 });
    expect(playBlocker()).toMatch(/still being computed/);
    useSim.setState({ progress: null, docOf: null });
    expect(playBlocker()).toMatch(/outdated/);
    useSim.setState({ docOf: useEditor.getState().doc, analysis: 'dc' });
    expect(playBlocker()).toMatch(/Transient/);
    useSim.setState({ analysis: 'tran', running: false });
    expect(playBlocker()).toMatch(/Run the simulation/);
  });

  it('plays from the start, advances with frames and ends at the run end, restoring editing', () => {
    play();
    expect(usePlayback.getState().mode).toBe('playing');
    expect(playbackLocked()).toBe(true);
    expect(useSim.getState().result?.playT).toBe(0);
    frame(performance.now() + 100); // first frame sets nothing big (dt from start)
    const t1 = usePlayback.getState().t;
    expect(t1).toBeGreaterThan(0);
    // 2× speed doubles the rate.
    setSpeed(2);
    for (let i = 0; i < 400 && usePlayback.getState().mode === 'playing'; i++) frame(performance.now() + 200 * (i + 2));
    expect(usePlayback.getState().mode).toBe('idle');
    expect(usePlayback.getState().t).toBe(runSpan()!.end);
    expect(playbackLocked()).toBe(false);
    // Back to the normal view: the end of the run (no cursor A), no playback time.
    expect(useSim.getState().result?.playT).toBeUndefined();
  });

  it('while locked: edits, undo and transient edits are refused; trace visibility is allowed', () => {
    const before = useEditor.getState().doc;
    // An undo step exists (an older drawing).
    useEditor.setState({ past: [updateComponent(before, id('R1'), { value: '1k' })] });
    seek(3e-3);
    expect(usePlayback.getState().mode).toBe('paused');
    const locked = useEditor.getState().doc;
    useEditor.getState().commit(updateComponent(locked, id('R1'), { value: '10k' }));
    expect(useEditor.getState().doc).toBe(locked);
    useEditor.getState().setDocTransient(updateComponent(locked, id('R1'), { rotation: 90 }));
    expect(useEditor.getState().doc).toBe(locked);
    useEditor.getState().undo();
    expect(useEditor.getState().doc).toBe(locked);
    const probe = locked.probes![0];
    const hidden = updateProbe(locked, probe.id, { hidden: true });
    expect(playbackAllows(hidden, locked)).toBe(true);
    useEditor.getState().commit(hidden);
    expect(useEditor.getState().doc.probes![0].hidden).toBe(true);
    // Stop restores editing.
    stop();
    useEditor.getState().commit(updateComponent(useEditor.getState().doc, id('R1'), { value: '10k' }));
    expect(useEditor.getState().doc.components.find((c) => c.id === id('R1'))!.value).toBe('10k');
  });

  it('seek and pause hold the instant; cursors stay independent; restart goes back', () => {
    setCursor('a', 1e-3);
    seek(6e-3);
    expect(useSim.getState().result?.playT).toBe(6e-3);
    setCursor('a', 2e-3); // moving cursor A during playback keeps the playback instant
    expect(useSim.getState().result?.playT).toBe(6e-3);
    expect(useSim.getState().cursorA).toBeCloseTo(2e-3, 6);
    play();
    pause();
    expect(usePlayback.getState().mode).toBe('paused');
    restart();
    expect(usePlayback.getState().t).toBe(runSpan()!.start);
    stop();
    // Back to cursor A's values.
    expect(useSim.getState().result?.playT).toBeUndefined();
  });

  it('stopping the simulation ends playback', () => {
    play();
    stopSim();
    expect(usePlayback.getState().mode).toBe('idle');
  });
});

describe('Zoolark screen during playback', () => {
  it('draws only the run up to the playback time, and the whole-run view without it', async () => {
    const { scopeView } = await import('../ui/scopeScreen');
    const { parseProject } = await import('../../persistence/serialize');
    const { registerSymbols } = await import('../testkit');
    const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');
    const doc = parseProject(fs.readFileSync('examples/v2/27-zoolark-rc-low-pass.schematic.json', 'utf8')).doc;
    registerSymbols(...Object.values(doc.symbols));
    const run = simulateTran(doc, getSym);
    const z = doc.components.find((c) => c.symbolId === 'eim-zoolark')!;
    const tr = run.tran!;
    const at = (t: number) => playbackSnapshot(run, t, 0);
    const whole = scopeView(z.id, snapshotAt(run, tr.points - 1), run, 1e-3)!;
    const early = scopeView(z.id, at(1.5e-3), run, 1e-3, 1.5e-3)!;
    expect(early.t![early.t!.length - 1]).toBeLessThanOrEqual(1.5e-3 + 1e-12);
    expect(whole.t![whole.t!.length - 1]).toBeGreaterThan(8e-3); // triggered window near the run end
    // Same time base: chosen from the whole run.
    expect(early.tdiv).toBe(whole.tdiv);
  });
});

describe('Simulation panel rows in a combined schematic + build document', () => {
  it('the same reference in both views is labelled with its view', async () => {
    const { tagViews } = await import('../ui/SimPanel');
    const { parseProject } = await import('../../persistence/serialize');
    const { resolveSymbol } = await import('../../library/registry');
    const fs: { readFileSync(p: string, enc: 'utf8'): string } = await import('node:' + 'fs');
    const doc = parseProject(fs.readFileSync('examples/v2/library/lm358-inverting-amplifier.schematic.json', 'utf8')).doc;
    const gs = (sid: string) => doc.symbols[sid] ?? resolveSymbol(sid);
    const rows = tagViews(doc.components.filter((c) => /^eim-/.test(c.symbolId)).map((c) => ({ c, name: c.ref })), doc, gs);
    const names = rows.map((r) => `${r.c.id}=${r.name}`).sort();
    expect(names).toEqual(['bb:c-M1-10=M1 · breadboard', 'bb:c-U2-2=U2 · breadboard', 'bb:c-Z1-9=Z1 · breadboard', 's:c-M1-13=M1 · schematic', 's:c-U2-1=U2 · schematic', 's:c-Z1-15=Z1 · schematic']);
    // Unique names stay as they are.
    const one = rows.filter((r) => r.c.id.startsWith('s:')).map((r) => ({ c: r.c, name: r.c.ref }));
    expect(tagViews(one, doc, gs).map((r) => r.name).sort()).toEqual(['M1', 'U2', 'Z1']);
  });
});

describe('probe tag layout', () => {
  it('tags at the same place stack without overlapping; a dragged tag keeps its offset', async () => {
    const { placeTags, tagRect } = await import('../ui/tagLayout');
    const at = { x: 100, y: 100 };
    const offs = placeTags([{ at, text: 'V- = 4.503 V' }, { at: { x: 104, y: 100 }, text: 'Vout = 4.519 V' }, { at, text: 'X', off: { x: 50, y: 0 } }], 1);
    const a = tagRect(at, 'V- = 4.503 V', 1, offs[0]);
    const b = tagRect({ x: 104, y: 100 }, 'Vout = 4.519 V', 1, offs[1]);
    expect(offs[0]).toBeUndefined();
    expect(a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
    expect(offs[2]).toEqual({ x: 50, y: 0 });
    // Apart already: nothing moves.
    expect(placeTags([{ at, text: 'A' }, { at: { x: 400, y: 100 }, text: 'B' }], 1)).toEqual([undefined, undefined]);
  });
});
