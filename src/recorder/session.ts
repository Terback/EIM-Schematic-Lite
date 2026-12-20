// Lesson Recorder session (V2.1): records THIS browser tab (the whole EEDraw interface) with the
// browser's own screen-sharing permission, optionally with microphone narration and the tab's
// sound, into one local video file. Independent of the editor: it never reads or changes the
// document, history, simulation or view, and never blocks editing.
//
// Privacy: capture starts only from the Start button, and only a browser tab may be recorded (a
// window or screen is refused; with the Capture Handle API, any tab but this one is refused). The
// microphone is opened only when it is switched on. Every track is stopped and the audio graph
// closed when the recording ends, fails or is cancelled. Nothing is uploaded.
import { create } from 'zustand';
import {
  activeTime,
  AUDIO_BITRATE,
  captureBox,
  checkSurface,
  containerOf,
  fitResolution,
  formatLabel,
  pickFormat,
  recordingFileName,
  SURFACE_MESSAGES,
  videoBitrate,
  type Container,
  type RecorderSettings,
} from './capabilities';
import { LOCK_NAME, openSink, writeMetaNow, deleteStored, type RecordingMeta, type Sink } from './storage';

export type Phase = 'idle' | 'starting' | 'countdown' | 'recording' | 'paused' | 'stopping';

export interface RecordingResult {
  blob: Blob;
  fileName: string;
  mime: string;
  container: Container;
  /** Active (unpaused) time, measured while recording. */
  durationMs: number;
  /** Duration is the last saved value of an interrupted recording (approximate). */
  approximate: boolean;
  size: number;
  audio: string;
  fps: number | null;
  /** Kept in the site's private storage (survives reloads until discarded or replaced). */
  stored: boolean;
  downloaded: boolean;
  /** Ended by a reload / closed tab; the file holds what was saved before. */
  interrupted: boolean;
  /** Why it ended early (sharing stopped, storage full, error), if it did. */
  note: string | null;
  startedAt: number;
}

interface RecorderState {
  phase: Phase;
  countdown: number;
  startedAt: number;
  pausedTotal: number;
  pausedSince: number | null;
  micMuted: boolean;
  hasMic: boolean;
  /** Message for the settings dialog (start failed). */
  error: string | null;
  /** Problem during the recording (mic disconnected …). */
  warning: string | null;
  result: RecordingResult | null;
  /** Bytes saved so far. */
  saved: number;
  storage: 'opfs' | 'memory' | null;
  /** Video path: 'fixed' = frames fitted to one size (frameWorker), 'direct' = the tab track. */
  pipeline: 'fixed' | 'direct' | null;
}

export const useRecorder = create<RecorderState>(() => ({
  phase: 'idle',
  countdown: 0,
  startedAt: 0,
  pausedTotal: 0,
  pausedSince: null,
  micMuted: false,
  hasMic: false,
  error: null,
  warning: null,
  result: null,
  saved: 0,
  storage: null,
  pipeline: null,
}));

export const isActive = (p: Phase) => p !== 'idle';

/** Active recording time now (ms). */
export function elapsed(s: Pick<RecorderState, 'startedAt' | 'pausedTotal' | 'pausedSince' | 'phase'>, now = performance.now()): number {
  if (s.phase !== 'recording' && s.phase !== 'paused' && s.phase !== 'stopping') return 0;
  return activeTime(s.startedAt, now, s.pausedTotal, s.pausedSince);
}

// ---------------------------------------------------------------------------------------------
// Runtime objects (never in the store)

interface Run {
  display: MediaStream;
  mic: MediaStream | null;
  ctx: AudioContext | null;
  micGain: GainNode | null;
  /** The microphone track recorded as it is (mute = disabled track, recorded as silence). */
  micDirect: MediaStreamTrack | null;
  recorder: MediaRecorder | null;
  sink: Sink | null;
  meta: RecordingMeta | null;
  timers: number[];
  releaseLock: (() => void) | null;
  cancelled: boolean;
  note: string | null;
  fps: number | null;
  audio: string;
  wallStart: number;
  /** Fixed-size video track (frame worker output) and its worker. */
  gen: MediaStreamTrack | null;
  frameWorker: Worker | null;
}

let run: Run | null = null;
/** Microphone gain (1 = unchanged); mute sets the gain to 0 and keeps this. */
let micLevel = 1;
/** Hooks for the UI (completion dialog). */
/** Called when a recording ends: its result, or null when nothing was captured (see `error`). */
let onFinished: ((r: RecordingResult | null) => void) | null = null;
export const setOnFinished = (f: ((r: RecordingResult | null) => void) | null) => {
  onFinished = f;
};

const set = (p: Partial<RecorderState>) => useRecorder.setState(p);

function stopStream(s: MediaStream | null | undefined) {
  s?.getTracks().forEach((t) => {
    try {
      t.stop();
    } catch {
      /* already stopped */
    }
  });
}

/** Stops every track, the audio graph, timers and the lock. Safe to call twice. */
function release(r: Run) {
  r.timers.forEach((t) => clearInterval(t));
  r.timers = [];
  stopStream(r.display);
  stopStream(r.mic);
  try {
    r.gen?.stop();
  } catch {
    /* already stopped */
  }
  r.gen = null;
  r.frameWorker?.terminate();
  r.frameWorker = null;
  r.mic = null;
  if (r.ctx && r.ctx.state !== 'closed') void r.ctx.close().catch(() => undefined);
  r.ctx = null;
  r.releaseLock?.();
  r.releaseLock = null;
}

function randomHandle(): string {
  const a = new Uint8Array(12);
  crypto.getRandomValues(a);
  return `eedraw-${Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

/** Every capture handle this page has set (all identify this tab). */
const issued: string[] = [];

/** Lets a capture of this tab identify itself (Capture Handle API, Chrome / Edge). Set again, with a
 *  new handle, before every capture: the browser may reset it (e.g. on navigation). */
function exposeHandle(): string | null {
  const md = navigator.mediaDevices as MediaDevices & { setCaptureHandleConfig?: (c: { handle: string; exposeOrigin: boolean; permittedOrigins: string[] }) => void };
  if (typeof md.setCaptureHandleConfig !== 'function') return null;
  try {
    const h = randomHandle();
    md.setCaptureHandleConfig({ handle: h, exposeOrigin: false, permittedOrigins: [location.origin] });
    issued.push(h);
    return h;
  } catch {
    return null;
  }
}

/** What this browser offers, for the settings dialog. */
export function support(): { canRecord: boolean; tabCheck: boolean; reason: string | null } {
  const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (!md || typeof md.getDisplayMedia !== 'function') return { canRecord: false, tabCheck: false, reason: 'This browser cannot record a tab. Use Chrome or Edge on a desktop computer.' };
  if (typeof MediaRecorder === 'undefined') return { canRecord: false, tabCheck: false, reason: 'This browser cannot record video (MediaRecorder is missing). Use Chrome or Edge.' };
  if (!pickFormat((t) => MediaRecorder.isTypeSupported(t), false)) return { canRecord: false, tabCheck: false, reason: 'This browser cannot record MP4 or WebM video.' };
  const tabCheck = typeof (md as MediaDevices & { setCaptureHandleConfig?: unknown }).setCaptureHandleConfig === 'function';
  return { canRecord: true, tabCheck, reason: null };
}

function errorText(e: unknown, what: 'tab' | 'mic'): string {
  const name = e instanceof DOMException || e instanceof Error ? e.name : '';
  if (what === 'tab') {
    if (name === 'NotAllowedError' || name === 'AbortError') return 'Recording was not started: the tab was not shared (cancelled or blocked).';
    if (name === 'InvalidStateError') return 'The browser needs a fresh click to share the tab. Press Start recording again.';
    if (name === 'NotSupportedError' || name === 'TypeError') return 'This browser cannot share a tab for recording. Use Chrome or Edge on a desktop computer.';
    return `The tab could not be shared (${name || 'error'}).`;
  }
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Microphone access is blocked. Allow the microphone for this site in the browser, or switch the microphone off.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'The selected microphone was not found. Choose another microphone or switch it off.';
  if (name === 'NotReadableError') return 'The microphone is in use by another program or cannot be opened.';
  return `The microphone could not be opened (${name || 'error'}).`;
}

export const micConstraints = (deviceId: string): MediaTrackConstraints => ({
  ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
});

/** Opens the microphone (only called when it is switched on). */
export async function openMic(deviceId: string): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: micConstraints(deviceId), video: false });
  } catch (e) {
    throw new Error(errorText(e, 'mic'));
  }
}

/** The captured page's capture handle (undefined = API missing). It can arrive a moment after the
 *  track ('capturehandlechange'), so a missing one is awaited briefly. */
async function capturedHandle(vt: MediaStreamTrack): Promise<{ handle?: string } | null | undefined> {
  const t = vt as MediaStreamTrack & { getCaptureHandle?: () => { handle?: string } | null };
  if (typeof t.getCaptureHandle !== 'function') return undefined;
  const now = t.getCaptureHandle();
  if (now?.handle && issued.includes(now.handle)) return now;
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      t.removeEventListener('capturehandlechange', done);
      resolve();
    };
    const timer = setTimeout(done, 2000);
    t.addEventListener('capturehandlechange', done);
  });
  return t.getCaptureHandle();
}

/** Region Capture: cropping to an element of this page works only when the track captures this
 *  very tab. true = this tab, false = refused, null = the browser cannot tell. The crop is undone
 *  at once (the whole tab is recorded). */
async function isSelfCapture(vt: MediaStreamTrack): Promise<boolean | null> {
  const CT = (globalThis as unknown as { CropTarget?: { fromElement(e: Element): Promise<unknown> } }).CropTarget;
  const t = vt as MediaStreamTrack & { cropTo?: (c: unknown) => Promise<void> };
  if (!CT?.fromElement || typeof t.cropTo !== 'function') return null;
  let target: unknown;
  try {
    target = await CT.fromElement(document.getElementById('root') ?? document.body);
  } catch {
    return null;
  }
  try {
    await t.cropTo(target);
  } catch {
    return false;
  }
  try {
    await t.cropTo(undefined);
  } catch {
    // could not undo the crop: the root element fills the tab, so nothing visible is lost
  }
  return true;
}

/** Frames of the captured tab fitted into one size fixed by the first frame (Insertable Streams,
 *  Chrome / Edge). Null when the browser lacks them or no frame arrives: the tab track is then
 *  recorded directly (a resized tab may then corrupt an MP4: see the known limitations). */
async function fixedSize(vt: MediaStreamTrack, resolution: RecorderSettings['resolution']): Promise<{ track: MediaStreamTrack; worker: Worker } | null> {
  const G = globalThis as unknown as {
    MediaStreamTrackProcessor?: new (o: { track: MediaStreamTrack }) => { readable: ReadableStream };
    MediaStreamTrackGenerator?: new (o: { kind: 'video' }) => MediaStreamTrack & { writable: WritableStream };
  };
  if (!G.MediaStreamTrackProcessor || !G.MediaStreamTrackGenerator) return null;
  let worker: Worker | null = null;
  let gen: (MediaStreamTrack & { writable: WritableStream }) | null = null;
  try {
    const proc = new G.MediaStreamTrackProcessor({ track: vt });
    gen = new G.MediaStreamTrackGenerator({ kind: 'video' });
    const w = new Worker(new URL('./frameWorker.ts', import.meta.url), { type: 'module' });
    worker = w;
    // The size is fixed by the first frame, which a still page may send only once it changes (the
    // recording controls appear): wait only for the worker to take the streams.
    const ready = new Promise<boolean>((resolve) => {
      const t = setTimeout(() => resolve(false), 5000);
      w.onmessage = (e: MessageEvent<{ op: string; w?: number; h?: number; message?: string }>) => {
        if (e.data.op === 'ready') {
          clearTimeout(t);
          resolve(true);
        } else if (e.data.op === 'error') {
          console.warn('Lesson Recorder: frame pipeline stopped:', e.data.message);
          if (useRecorder.getState().phase === 'recording' || useRecorder.getState().phase === 'paused') set({ warning: 'The picture stopped updating (the video pipeline failed). Stop and start a new recording.' });
        }
      };
      w.onerror = () => {
        clearTimeout(t);
        resolve(false);
      };
    });
    w.postMessage({ readable: proc.readable, writable: gen.writable, resolution, bg: '#0f172a' }, [proc.readable as unknown as Transferable, gen.writable as unknown as Transferable]);
    if (!(await ready)) throw new Error('frame worker did not start');
    return { track: gen, worker: w };
  } catch (err) {
    console.warn('Lesson Recorder: fixed-size video pipeline unavailable, recording the tab track directly:', err instanceof Error ? err.message : String(err));
    worker?.terminate();
    gen?.stop();
    return null;
  }
}

const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Starts a recording. Call straight from the Start click (the browser asks to share only after a
 * user action). `micStream` = an already open microphone (the settings dialog's level meter);
 * ownership passes to the recorder. Resolves when recording runs, or after a failure (store.error).
 */
export async function startRecording(settings: RecorderSettings, opts: { micStream?: MediaStream | null; project?: string | null; product?: string } = {}): Promise<boolean> {
  if (run || useRecorder.getState().phase !== 'idle') {
    stopStream(opts.micStream);
    return false;
  }
  set({ phase: 'starting', error: null, warning: null, micMuted: false, saved: 0, storage: null });
  const handle = exposeHandle();
  const box = captureBox(settings.resolution);
  const video: MediaTrackConstraints & Record<string, unknown> = {
    displaySurface: 'browser',
    frameRate: { ideal: settings.fps, max: settings.fps },
    ...(box ? { width: { max: box.w }, height: { max: box.h } } : {}),
  };
  const req = {
    video,
    // Tab sound as played: no voice processing (that is for microphones), still heard locally.
    audio: settings.tabAudio ? { suppressLocalAudioPlayback: false, echoCancellation: false, noiseSuppression: false, autoGainControl: false } : false,
    preferCurrentTab: true,
    selfBrowserSurface: 'include',
    surfaceSwitching: 'exclude',
    monitorTypeSurfaces: 'exclude',
    systemAudio: 'exclude',
  } as DisplayMediaStreamOptions;

  let display: MediaStream;
  try {
    display = await navigator.mediaDevices.getDisplayMedia(req);
  } catch (e) {
    stopStream(opts.micStream);
    set({ phase: 'idle', error: errorText(e, 'tab') });
    return false;
  }

  const r: Run = {
    display,
    mic: null,
    ctx: null,
    micGain: null,
    micDirect: null,
    recorder: null,
    sink: null,
    meta: null,
    timers: [],
    releaseLock: null,
    cancelled: false,
    note: null,
    fps: null,
    audio: 'none',
    wallStart: Date.now(),
    gen: null,
    frameWorker: null,
  };
  run = r;
  const fail = (message: string) => {
    release(r);
    void r.sink?.abort();
    if (run === r) run = null;
    set({ phase: 'idle', error: message, countdown: 0 });
    return false;
  };

  // Only this tab.
  const vt = display.getVideoTracks()[0];
  if (!vt) {
    stopStream(opts.micStream);
    return fail('The browser returned no video to record.');
  }
  const vs = vt.getSettings() as MediaTrackSettings & { displaySurface?: string };
  const self = vs.displaySurface === 'browser' ? await isSelfCapture(vt) : null;
  const captured = self === true ? undefined : await capturedHandle(vt);
  const check = checkSurface(vs.displaySurface, handle ? issued : [], captured, self);
  if (!check.ok) {
    stopStream(opts.micStream);
    return fail(SURFACE_MESSAGES[check.reason]);
  }
  if ('contentHint' in vt) vt.contentHint = 'detail';
  r.fps = typeof vs.frameRate === 'number' ? Math.round(vs.frameRate) : settings.fps;

  // Microphone.
  if (settings.mic) {
    try {
      r.mic = opts.micStream && opts.micStream.getAudioTracks().some((t) => t.readyState === 'live') ? opts.micStream : await openMic(settings.micDevice);
    } catch (e) {
      stopStream(opts.micStream);
      return fail(e instanceof Error ? e.message : String(e));
    }
  } else stopStream(opts.micStream);

  // One audio track. The microphone alone at 100 % is recorded as it is (lowest delay against the
  // picture; its device already runs for the level meter). Tab sound, both sources or a changed
  // volume go through Web Audio: recorded directly, the tab sound's first data sometimes reached
  // the recorder late and the whole sound track came out 0.1–0.24 s EARLY (about one recording in
  // four, Edge 159, e2e sync suite); through Web Audio it follows the audio clock and stayed
  // 0.07–0.13 s late in every measured run. Never played back (no echo).
  const tabTrack = display.getAudioTracks()[0] ?? null;
  const micTrack = r.mic?.getAudioTracks()[0] ?? null;
  const tracks: MediaStreamTrack[] = [];
  const audioParts: string[] = [];
  if (micTrack) {
    audioParts.push('microphone');
    micTrack.addEventListener('ended', () => {
      if (run === r) set({ warning: 'The microphone was disconnected. Recording continues without narration.' });
    });
  }
  if (tabTrack) audioParts.push('tab sound');
  micLevel = Math.max(0, Math.min(2, settings.micVolume / 100));
  const direct = micTrack && !tabTrack && settings.micVolume === 100 ? micTrack : null;
  if (direct) {
    tracks.push(direct);
    r.micDirect = direct === micTrack ? micTrack : null;
  } else if (micTrack || tabTrack) {
    try {
      const ctx = new AudioContext({ latencyHint: 'interactive' });
      r.ctx = ctx;
      if (ctx.state === 'suspended') await ctx.resume().catch(() => undefined);
      const dest = ctx.createMediaStreamDestination();
      if (micTrack) {
        const g = ctx.createGain();
        g.gain.value = micLevel;
        ctx.createMediaStreamSource(new MediaStream([micTrack])).connect(g).connect(dest);
        r.micGain = g;
      }
      if (tabTrack) ctx.createMediaStreamSource(new MediaStream([tabTrack])).connect(dest);
      tracks.push(...dest.stream.getAudioTracks());
    } catch {
      return fail('The audio could not be prepared for recording.');
    }
  } else if (settings.tabAudio) {
    set({ warning: 'The browser did not share the tab sound. Recording without it.' });
  }
  // One output size for the whole recording (see frameWorker.ts). Mixed audio is about 0.1 s behind
  // the picture (Edge, measured; the direct path about 0.05 s). The recorder stamps the frames
  // itself, so the page cannot hold the picture back to compensate.
  const fixed = await fixedSize(vt, settings.resolution);
  if (fixed) {
    r.gen = fixed.track;
    r.frameWorker = fixed.worker;
  }
  tracks.unshift(fixed?.track ?? vt);
  set({ pipeline: fixed ? 'fixed' : 'direct' });
  r.audio = audioParts.length ? audioParts.join(' + ') : 'none';
  const hasAudio = tracks.length > 1;

  const fmt = pickFormat((t) => MediaRecorder.isTypeSupported(t), hasAudio);
  if (!fmt) return fail('This browser cannot record MP4 or WebM video.');

  // Output size as the browser delivers it (never more than the tab).
  // Bit rate from the size the browser reports (an estimate: the exact size comes with the first frame).
  const est = fitResolution(typeof vs.width === 'number' ? vs.width : 1920, typeof vs.height === 'number' ? vs.height : 1080, settings.resolution);
  const w = est.w;
  const h = est.h;
  const vbps = videoBitrate(w, h, r.fps ?? settings.fps);

  const sink = await openSink(fmt.mime, fmt.container, (message, quota) => {
    if (run !== r) return;
    r.note = quota ? 'Storage was full: the recording stopped there. Everything recorded until then is kept.' : `Saving failed (${message}). Everything recorded until then is kept.`;
    void stopRecording();
  });
  r.sink = sink;
  set({ storage: sink.kind });

  // The browser's "Stop sharing" ends the recording (or the countdown).
  vt.addEventListener('ended', () => {
    if (run !== r) return;
    const p = useRecorder.getState().phase;
    if (p === 'countdown' || p === 'starting') {
      r.cancelled = true;
      return;
    }
    r.note = r.note ?? 'Sharing was stopped from the browser.';
    void stopRecording();
  });

  // Countdown (its overlay is removed before the first frame is recorded).
  for (let n = settings.countdown; n > 0; n--) {
    set({ phase: 'countdown', countdown: n });
    await sleep(1000);
    if (r.cancelled) {
      fail('Recording cancelled.');
      set({ error: null });
      return false;
    }
  }
  set({ countdown: 0, phase: 'starting' });
  await nextFrame();
  await nextFrame();
  await sleep(settings.countdown ? 120 : 0);
  if (r.cancelled || vt.readyState !== 'live') {
    fail('Recording cancelled.');
    set({ error: null });
    return false;
  }

  let rec: MediaRecorder;
  try {
    rec = new MediaRecorder(new MediaStream(tracks), {
      mimeType: fmt.mime,
      videoBitsPerSecond: vbps,
      ...(hasAudio ? { audioBitsPerSecond: AUDIO_BITRATE } : {}),
    });
  } catch {
    return fail(`This browser refused to record ${formatLabel(fmt.mime)}.`);
  }
  r.recorder = rec;
  const actualMime = rec.mimeType || fmt.mime;
  const container = containerOf(actualMime) ?? fmt.container;
  const fileName = recordingFileName(new Date(r.wallStart), container, opts.project, opts.product);
  r.meta = {
    version: 1,
    file: `recording.${container}`,
    mime: actualMime,
    container,
    fileName,
    startedAt: r.wallStart,
    durationMs: 0,
    state: 'recording',
    downloaded: false,
    audio: r.audio,
    fps: r.fps ?? undefined,
  };
  if (container !== fmt.container && sink.kind === 'opfs') {
    // The browser picked another container than asked: never store it under a wrong extension.
    await sink.abort();
    return fail('The browser changed the recording format unexpectedly. Please try again.');
  }

  rec.ondataavailable = (e) => {
    if (e.data && e.data.size) sink.write(e.data);
    set({ saved: sink.size() });
  };
  rec.onerror = () => {
    if (run !== r) return;
    r.note = 'The browser reported a recording error. Everything recorded until then is kept.';
    void stopRecording();
  };

  // Another tab must not treat this file as abandoned.
  if (navigator.locks?.request) {
    void navigator.locks
      .request(LOCK_NAME, () => new Promise<void>((resolve) => (r.releaseLock = resolve)))
      .catch(() => undefined);
  }
  sink.writeMeta(r.meta);

  try {
    rec.start(1000);
  } catch {
    return fail('The browser could not start recording.');
  }
  const now = performance.now();
  set({ phase: 'recording', startedAt: now, pausedTotal: 0, pausedSince: null, hasMic: !!r.mic, micMuted: false });
  // Keep the saved duration current, for an interrupted recording.
  r.timers.push(
    window.setInterval(() => {
      if (run !== r || !r.meta) return;
      r.meta.durationMs = elapsed(useRecorder.getState());
      sink.writeMeta(r.meta);
      set({ saved: sink.size() });
    }, 5000),
  );
  return true;
}

export function pauseRecording() {
  const s = useRecorder.getState();
  if (!run?.recorder || s.phase !== 'recording') return;
  try {
    run.recorder.pause();
  } catch {
    return;
  }
  set({ phase: 'paused', pausedSince: performance.now() });
}

export function resumeRecording() {
  const s = useRecorder.getState();
  if (!run?.recorder || s.phase !== 'paused' || s.pausedSince === null) return;
  try {
    run.recorder.resume();
  } catch {
    return;
  }
  set({ phase: 'recording', pausedTotal: s.pausedTotal + (performance.now() - s.pausedSince), pausedSince: null });
}

export function setMicMuted(muted: boolean) {
  const r = run;
  if (r?.micDirect) r.micDirect.enabled = !muted;
  else if (r?.micGain && r.ctx) r.micGain.gain.setValueAtTime(muted ? 0 : micLevel, r.ctx.currentTime);
  else return;
  set({ micMuted: muted });
}

/** Mic volume while recording (0–200 %). */
export function setMicVolume(pct: number) {
  micLevel = Math.max(0, Math.min(2, pct / 100));
  const r = run;
  if (r?.micGain && r.ctx && !useRecorder.getState().micMuted) r.micGain.gain.setValueAtTime(micLevel, r.ctx.currentTime);
}

/** Cancels during the countdown (nothing is kept). */
export function cancelCountdown() {
  if (run && (useRecorder.getState().phase === 'countdown' || useRecorder.getState().phase === 'starting')) run.cancelled = true;
}

/** Stops and finishes the recording: the file is complete when the completion dialog opens. */
export async function stopRecording(): Promise<void> {
  const r = run;
  const s = useRecorder.getState();
  if (!r || !r.recorder || !r.sink || !r.meta || (s.phase !== 'recording' && s.phase !== 'paused')) return;
  const durationMs = elapsed(s);
  set({ phase: 'stopping', pausedSince: s.pausedSince, warning: null });
  const rec = r.recorder;
  await new Promise<void>((resolve) => {
    if (rec.state === 'inactive') return resolve();
    rec.addEventListener('stop', () => resolve(), { once: true });
    try {
      rec.stop();
    } catch {
      resolve();
    }
  });
  // The tracks and microphone go off at once; the file is finished afterwards.
  release(r);
  r.meta.durationMs = durationMs;
  r.meta.state = 'done';
  r.sink.writeMeta(r.meta);
  let blob: Blob;
  try {
    blob = await r.sink.close({ durationMs, mp4: r.meta.container === 'mp4' });
  } catch (e) {
    run = null;
    set({ phase: 'idle', error: `The recording could not be finished: ${e instanceof Error ? e.message : String(e)}` });
    return;
  }
  if (blob.size === 0) {
    // Stopped before the browser delivered any video: there is nothing to keep or play.
    run = null;
    if (r.sink.kind === 'opfs') await deleteStored().catch(() => undefined);
    set({ phase: 'idle', countdown: 0, saved: 0, error: 'The recording was stopped before any video was captured, so nothing was saved. Record for at least a second.' });
    onFinished?.(null);
    return;
  }
  const result: RecordingResult = {
    blob,
    fileName: r.meta.fileName,
    mime: r.meta.mime,
    container: r.meta.container,
    durationMs,
    approximate: false,
    size: blob.size,
    audio: r.audio,
    fps: r.fps,
    stored: r.sink.kind === 'opfs',
    downloaded: false,
    interrupted: false,
    note: r.note,
    startedAt: r.wallStart,
  };
  run = null;
  set({ phase: 'idle', result, countdown: 0, saved: blob.size });
  onFinished?.(result);
}

/** A recording found in storage after a reload (or kept from earlier). */
export function adoptStored(meta: RecordingMeta, blob: Blob): RecordingResult {
  const result: RecordingResult = {
    blob,
    fileName: meta.fileName,
    mime: meta.mime,
    container: meta.container,
    durationMs: meta.durationMs,
    approximate: meta.state === 'recording',
    size: blob.size,
    audio: meta.audio || 'none',
    fps: meta.fps ?? null,
    stored: true,
    downloaded: meta.downloaded,
    interrupted: meta.state === 'recording',
    note: meta.state === 'recording' ? 'The page was closed or reloaded while recording. This is the part saved before that.' : null,
    startedAt: meta.startedAt,
  };
  set({ result });
  return result;
}

function metaOf(r: RecordingResult): RecordingMeta {
  return {
    version: 1,
    file: `recording.${r.container}`,
    mime: r.mime,
    container: r.container,
    fileName: r.fileName,
    startedAt: r.startedAt,
    durationMs: r.durationMs,
    state: 'done',
    downloaded: r.downloaded,
    audio: r.audio,
    fps: r.fps ?? undefined,
  };
}

/** Saves the video through the browser's download (the file name keeps the real container). */
export function downloadResult() {
  const r = useRecorder.getState().result;
  if (!r) return;
  const url = URL.createObjectURL(r.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = r.fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  const next = { ...r, downloaded: true };
  set({ result: next });
  if (r.stored) void writeMetaNow(metaOf(next));
}

/** Deletes the recording (memory and private storage). */
export async function discardResult() {
  const r = useRecorder.getState().result;
  set({ result: null });
  if (r?.stored) await deleteStored();
}

// Leaving the page while recording loses the rest: ask first. The part saved so far stays.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (e) => {
    const p = useRecorder.getState().phase;
    if (p === 'recording' || p === 'paused' || p === 'stopping' || p === 'countdown') {
      e.preventDefault();
      e.returnValue = '';
    }
  });
}

