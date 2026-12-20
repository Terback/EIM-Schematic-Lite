// Lesson Recorder interface (V2.1): the toolbar Record control (button, then the compact recording
// controls), the settings dialog, the countdown and the completion dialog. Recording never locks
// the editor: the dialogs exist only before and after a recording.
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { useEditor } from '../store/editorStore';
import { Modal } from '../components/dialogs/Modal';
import { storageKey } from '../persistence/storageKeys';
import { PRODUCT_NAME } from '../brand';
import { useEmbed } from '../share/embed';
import {
  bytesPerMinute,
  COUNTDOWNS,
  extensionOf,
  fitResolution,
  formatBytes,
  formatDuration,
  formatLabel,
  FRAME_RATES,
  parseSettings,
  pickFormat,
  RESOLUTION_LABELS,
  RESOLUTIONS,
  videoBitrate,
  type RecorderSettings,
} from './capabilities';
import {
  adoptStored,
  cancelCountdown,
  discardResult,
  downloadResult,
  elapsed,
  micConstraints,
  pauseRecording,
  resumeRecording,
  setMicMuted,
  setMicVolume,
  setOnFinished,
  startRecording,
  stopRecording,
  support,
  useRecorder,
} from './session';
import { deleteStored, freeSpace, loadStored, opfsAvailable, withMp4Duration } from './storage';

// ---------------------------------------------------------------------------------------------
// Settings (a local browser preference; never in projects)

const KEY = storageKey('recorder');

function readSettings(): RecorderSettings {
  try {
    const raw = localStorage.getItem(KEY);
    return parseSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return parseSettings(null);
  }
}

export const useRecorderSettings = create<{ s: RecorderSettings; update: (p: Partial<RecorderSettings>) => void }>((set, get) => ({
  s: parseSettings(null),
  update: (p) => {
    const s = { ...get().s, ...p };
    set({ s });
    try {
      localStorage.setItem(KEY, JSON.stringify(s));
    } catch {
      /* storage unavailable: settings last for this session */
    }
  },
}));

/** Recording is offered only in the full editor in its own tab (never in embeds or frames). */
export function recordingAllowed(embed: unknown): boolean {
  if (embed) return false;
  try {
    return window.top === window.self;
  } catch {
    return false;
  }
}

let initialised = false;
/** App start: settings, the completion hook and a recording left from an earlier visit. */
export function initRecorder() {
  if (initialised) return;
  initialised = true;
  useRecorderSettings.setState({ s: readSettings() });
  setOnFinished((r) => (r ? openWhenFree() : useEditor.getState().setDialog({ type: 'recorder' })));
  void (async () => {
    const st = await loadStored();
    if (!st || st.busy || useRecorder.getState().phase !== 'idle' || useRecorder.getState().result) return;
    if (st.file.size === 0) {
      // Closed before any video arrived: nothing to recover.
      await deleteStored().catch(() => undefined);
      return;
    }
    // An interrupted MP4 never got its duration: use the last saved one (for this download only).
    const file = st.meta.state === 'recording' && st.meta.container === 'mp4' && st.meta.durationMs > 0 ? await withMp4Duration(st.file, st.meta.durationMs) : st.file;
    const r = adoptStored(st.meta, file);
    if (!r.downloaded) openWhenFree();
  })();
}

/** Opens the completion dialog now, or as soon as the dialog in use is closed. */
function openWhenFree() {
  const open = () => useEditor.getState().setDialog({ type: 'recording' });
  if (!useEditor.getState().dialog) return open();
  const unsub = useEditor.subscribe((s) => {
    if (!s.dialog) {
      unsub();
      if (useRecorder.getState().result) open();
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Icons

const RecIcon = ({ size = 15 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden>
    <circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" strokeWidth="1.4" />
    <circle cx="8" cy="8" r="3.4" fill="#dc2626" />
  </svg>
);
const PauseIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
    <rect x="3.5" y="2.5" width="3" height="11" rx="0.8" />
    <rect x="9.5" y="2.5" width="3" height="11" rx="0.8" />
  </svg>
);
const PlayIcon = () => (
  <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
    <path d="M4 2.5v11l9-5.5z" />
  </svg>
);
const StopIcon = () => (
  <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
    <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" />
  </svg>
);
const MicIcon = ({ off }: { off?: boolean }) => (
  <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden>
    <rect x="5.5" y="1.5" width="5" height="8.5" rx="2.5" />
    <path d="M3 8a5 5 0 0 0 10 0M8 13v2" />
    {off && <path d="M2 2l12 12" stroke="#dc2626" />}
  </svg>
);

// ---------------------------------------------------------------------------------------------
// Toolbar control

function Clock() {
  const [, tick] = useState(0);
  const s = useRecorder();
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, []);
  return <span className="tabular-nums">{formatDuration(elapsed(s))}</span>;
}

/** Record button; while recording, the compact controls take its place (nothing over the canvas). */
export function RecordControl() {
  const embed = useEmbed((s) => s.cfg);
  const phase = useRecorder((s) => s.phase);
  const muted = useRecorder((s) => s.micMuted);
  const hasMic = useRecorder((s) => s.hasMic);
  const warning = useRecorder((s) => s.warning);
  const setDialog = useEditor((s) => s.setDialog);
  if (!recordingAllowed(embed)) return null;

  if (phase === 'idle' || phase === 'countdown' || phase === 'starting') {
    return (
      <button
        className="ml-1 flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2.5 text-[12.5px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 @min-[1000px]:h-[38px]"
        onClick={() => setDialog({ type: 'recorder' })}
        disabled={phase !== 'idle'}
        data-testid="record"
        title="Lesson Recorder: record this tab with narration"
        aria-label="Record lesson"
      >
        <RecIcon />
        <span className="hidden @min-[1280px]:inline">{phase === 'idle' ? 'Record' : 'Starting…'}</span>
      </button>
    );
  }
  const paused = phase === 'paused';
  const stopping = phase === 'stopping';
  const btn = 'flex h-7 w-7 items-center justify-center rounded text-slate-600 hover:bg-white hover:text-slate-900 disabled:opacity-40';
  return (
    <div
      className="ml-1 flex h-8 shrink-0 items-center gap-0.5 rounded-md border border-red-200 bg-red-50 pl-2 pr-0.5 text-[12.5px] font-medium text-red-700 @min-[1000px]:h-[38px]"
      data-testid="rec-bar"
      data-phase={phase}
      role="group"
      aria-label="Recording controls"
      title={warning ?? undefined}
    >
      <span className={`mr-1 inline-block h-2.5 w-2.5 rounded-full bg-red-600 ${paused || stopping ? '' : 'animate-pulse'}`} aria-hidden />
      <span className="mr-1 min-w-[38px]" data-testid="rec-time">
        {stopping ? 'Saving…' : <Clock />}
      </span>
      {paused && <span className="mr-1 hidden text-[11px] uppercase tracking-wide text-red-500 @min-[1100px]:inline">Paused</span>}
      {warning && (
        <span className="mr-1 text-amber-600" data-testid="rec-warning" aria-label={warning}>
          ⚠
        </span>
      )}
      {paused ? (
        <button className={btn} onClick={resumeRecording} disabled={stopping} data-testid="rec-resume" title="Resume recording" aria-label="Resume recording">
          <PlayIcon />
        </button>
      ) : (
        <button className={btn} onClick={pauseRecording} disabled={stopping} data-testid="rec-pause" title="Pause recording" aria-label="Pause recording">
          <PauseIcon />
        </button>
      )}
      {hasMic && (
        <button
          className={`${btn} ${muted ? 'text-red-600' : ''}`}
          onClick={() => setMicMuted(!muted)}
          disabled={stopping}
          data-testid="rec-mute"
          aria-pressed={muted}
          title={muted ? 'Microphone muted: click to unmute' : 'Mute microphone'}
          aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
        >
          <MicIcon off={muted} />
        </button>
      )}
      <button className={`${btn} text-red-700`} onClick={() => void stopRecording()} disabled={stopping} data-testid="rec-stop" title="Stop and save the recording" aria-label="Stop recording">
        <StopIcon />
      </button>
    </div>
  );
}

/** Big countdown in the middle of the window; gone before the first recorded frame. */
export function RecordCountdown() {
  const phase = useRecorder((s) => s.phase);
  const n = useRecorder((s) => s.countdown);
  useEffect(() => {
    if (phase !== 'countdown') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        cancelCountdown();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [phase]);
  if (phase !== 'countdown' || n <= 0) return null;
  return (
    <div className="ui-zoom pointer-events-none fixed inset-0 z-[60] flex items-center justify-center" data-testid="rec-countdown">
      <div className="pointer-events-auto flex flex-col items-center gap-3 rounded-2xl bg-slate-900/80 px-10 py-6 text-white shadow-2xl">
        <div className="text-[13px] uppercase tracking-wider text-slate-300">Recording starts in</div>
        <div className="text-[64px] font-semibold leading-none tabular-nums">{n}</div>
        <button className="rounded-md border border-white/30 px-3 py-1 text-[12.5px] hover:bg-white/10" onClick={cancelCountdown} data-testid="rec-countdown-cancel">
          Cancel (Esc)
        </button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Settings dialog

interface MicPreview {
  stream: MediaStream;
  ctx: AudioContext;
  gain: GainNode;
  analyser: AnalyserNode;
}

function LevelMeter({ analyser }: { analyser: AnalyserNode | null }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!analyser) return;
    const buf = new Float32Array(analyser.fftSize);
    let raf = 0;
    const loop = () => {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      const rms = Math.sqrt(sum / buf.length);
      const db = 20 * Math.log10(Math.max(rms, 1e-5));
      const pct = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
      if (bar.current) {
        bar.current.style.width = `${pct}%`;
        bar.current.dataset.level = pct.toFixed(0);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [analyser]);
  return (
    <div className="h-2 w-full overflow-hidden rounded bg-slate-200" aria-label="Microphone level" role="meter">
      <div ref={bar} className="h-full bg-gradient-to-r from-green-500 via-green-500 to-amber-500 transition-[width] duration-75" style={{ width: '0%' }} data-testid="mic-level" />
    </div>
  );
}

export function RecorderDialog() {
  const close = () => useEditor.getState().setDialog(null);
  const { s, update } = useRecorderSettings();
  const error = useRecorder((st) => st.error);
  const last = useRecorder((st) => st.result);
  const sup = useState(() => support())[0];
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [micError, setMicError] = useState<string | null>(null);
  const [preview, setPreview] = useState<MicPreview | null>(null);
  const [free, setFree] = useState<number | null>(null);
  const handedOver = useRef(false);
  const previewRef = useRef<MicPreview | null>(null);
  previewRef.current = preview;

  useEffect(() => {
    void freeSpace().then(setFree);
  }, []);

  // The microphone is opened only while it is switched on (for the level meter, then the recording).
  useEffect(() => {
    if (!s.mic || !sup.canRecord) return;
    let cancelled = false;
    let mine: MicPreview | null = null;
    setMicError(null);
    void (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(s.micDevice), video: false });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const ctx = new AudioContext();
        const gain = ctx.createGain();
        gain.gain.value = s.micVolume / 100;
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(gain).connect(analyser);
        mine = { stream, ctx, gain, analyser };
        setPreview(mine);
        const list = await navigator.mediaDevices.enumerateDevices();
        if (!cancelled) setDevices(list.filter((d) => d.kind === 'audioinput'));
      } catch (e) {
        const name = e instanceof DOMException ? e.name : '';
        if (!cancelled)
          setMicError(
            name === 'NotAllowedError' || name === 'SecurityError'
              ? 'Microphone access is blocked. Allow it for this site in the browser (the icon in the address bar), or switch the microphone off.'
              : name === 'NotFoundError' || name === 'OverconstrainedError'
                ? 'No microphone was found. Connect one, choose another, or switch the microphone off.'
                : 'The microphone could not be opened. It may be in use by another program.',
          );
      }
    })();
    return () => {
      cancelled = true;
      if (mine) {
        void mine.ctx.close().catch(() => undefined);
        if (!handedOver.current) mine.stream.getTracks().forEach((t) => t.stop());
      }
      setPreview(null);
    };
    // The volume is applied separately; reopening only for on/off and device changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.mic, s.micDevice, sup.canRecord]);

  useEffect(() => {
    if (preview) preview.gain.gain.value = s.micVolume / 100;
    setMicVolume(s.micVolume);
  }, [preview, s.micVolume]);

  const fmtAudio = s.mic || s.tabAudio;
  const fmt = sup.canRecord ? pickFormat((t) => MediaRecorder.isTypeSupported(t), fmtAudio) : null;
  const vw = Math.round(window.innerWidth * (window.devicePixelRatio || 1));
  const vh = Math.round(window.innerHeight * (window.devicePixelRatio || 1));
  const out = fitResolution(vw, vh, s.resolution);
  const perMin = bytesPerMinute(videoBitrate(out.w, out.h, s.fps), fmtAudio);
  const minutes = free === null ? null : Math.floor(free / perMin);
  const persistent = opfsAvailable();
  const blocked = !sup.canRecord || (s.mic && !!micError);

  const start = () => {
    const mic = s.mic ? (previewRef.current?.stream ?? null) : null;
    handedOver.current = !!mic;
    close();
    void startRecording(s, { micStream: mic, project: useEditor.getState().fileName, product: PRODUCT_NAME }).then((ok) => {
      if (!ok && useRecorder.getState().error) useEditor.getState().setDialog({ type: 'recorder' });
    });
  };

  const seg = (active: boolean) =>
    `flex-1 rounded px-2 py-1 text-[12.5px] font-medium ${active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`;
  const row = 'grid grid-cols-[110px_1fr] items-center gap-3';
  const lbl = 'text-[12.5px] font-medium text-slate-600';

  return (
    <Modal
      title="Lesson Recorder"
      onClose={close}
      width={520}
      maxHeight={90}
      testId="recorder-dialog"
      footer={
        <>
          <button className="btn" onClick={close}>
            Cancel
          </button>
          <button className="btn-primary" onClick={start} disabled={blocked} data-testid="rec-start">
            <RecIcon size={14} />
            Start recording
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-[13px] text-slate-700">
        <p className="text-[12.5px] leading-relaxed text-slate-500">
          Records this {PRODUCT_NAME} tab (the whole interface) with your narration. When the browser asks, choose <b>this tab</b>. Other tabs, windows and the desktop are
          never recorded. Everything stays on this computer.
        </p>
        {!sup.canRecord && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900" data-testid="rec-unsupported">
            {sup.reason}
          </div>
        )}
        {error && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-red-800" data-testid="rec-error" role="alert">
            {error}
          </div>
        )}

        <div className={row}>
          <span className={lbl}>Resolution</span>
          <select className="rounded border border-slate-300 px-2 py-1 text-[13px]" value={s.resolution} onChange={(e) => update({ resolution: e.target.value as RecorderSettings['resolution'] })} data-testid="rec-resolution">
            {RESOLUTIONS.map((r) => (
              <option key={r} value={r}>
                {RESOLUTION_LABELS[r]}
              </option>
            ))}
          </select>
        </div>
        <div className="-mt-2 pl-[122px] text-[11.5px] text-slate-500" data-testid="rec-expected">
          This tab is {vw} × {vh} pixels: the video will be about {out.w} × {out.h} (aspect ratio kept, never enlarged).
        </div>
        <div className={row}>
          <span className={lbl}>Frame rate</span>
          <div className="flex rounded-md bg-slate-100 p-0.5">
            {FRAME_RATES.map((f) => (
              <button key={f} className={seg(s.fps === f)} onClick={() => update({ fps: f })} data-testid={`rec-fps-${f}`}>
                {f} FPS
              </button>
            ))}
          </div>
        </div>
        <div className={row}>
          <span className={lbl}>Countdown</span>
          <div className="flex rounded-md bg-slate-100 p-0.5">
            {COUNTDOWNS.map((c) => (
              <button key={c} className={seg(s.countdown === c)} onClick={() => update({ countdown: c })} data-testid={`rec-countdown-${c}`}>
                {c ? `${c} s` : 'Off'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2 rounded-md border border-slate-200 p-3">
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={s.mic} onChange={(e) => update({ mic: e.target.checked })} data-testid="rec-mic" />
            Microphone narration
          </label>
          {s.mic && (
            <>
              {micError ? (
                <div className="text-[12.5px] text-red-700" data-testid="rec-mic-error" role="alert">
                  {micError}
                </div>
              ) : (
                <>
                  <select className="rounded border border-slate-300 px-2 py-1 text-[13px]" value={s.micDevice} onChange={(e) => update({ micDevice: e.target.value })} data-testid="rec-mic-device">
                    <option value="">Default microphone</option>
                    {devices
                      .filter((d) => d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
                      .map((d, i) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Microphone ${i + 1}`}
                        </option>
                      ))}
                  </select>
                  <div className="flex items-center gap-3">
                    <span className="w-12 text-[12px] text-slate-500">Level</span>
                    <LevelMeter analyser={preview?.analyser ?? null} />
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="w-12 text-[12px] text-slate-500">Volume</span>
                    <input type="range" min={0} max={200} step={5} value={s.micVolume} onChange={(e) => update({ micVolume: Number(e.target.value) })} className="flex-1" data-testid="rec-mic-volume" />
                    <span className="w-10 text-right text-[12px] tabular-nums text-slate-500">{s.micVolume}%</span>
                  </div>
                </>
              )}
            </>
          )}
          <label className="flex items-center gap-2 font-medium">
            <input type="checkbox" checked={s.tabAudio} onChange={(e) => update({ tabAudio: e.target.checked })} data-testid="rec-tab-audio" />
            Tab sound
            <span className="text-[11.5px] font-normal text-slate-500">(sounds played by this tab, if the browser can share them)</span>
          </label>
          <div className="text-[11.5px] text-slate-500">Narration and tab sound are mixed into one track. Nothing is played back, so there is no echo.</div>
        </div>

        <div className="rounded-md bg-slate-50 px-3 py-2 text-[12px] leading-relaxed text-slate-600" data-testid="rec-format-info">
          <div>
            Format: <b data-testid="rec-format">{fmt ? `${formatLabel(fmt.mime)}, .${extensionOf(fmt.container)}` : '—'}</b>
            {fmt && fmt.container !== 'mp4' && (
              <span className="block text-amber-700" data-testid="rec-webm-note">
                This browser cannot record MP4, so the video is saved as WebM (plays in Chrome, Edge, Firefox and VLC). It is never renamed to .mp4. For MP4, use a current
                Chrome or Edge.
              </span>
            )}
          </div>
          <div>
            About {formatBytes(perMin)} per minute at most (less when the screen is still).
            {minutes !== null && (
              <span data-testid="rec-room">
                {' '}
                Room for about {minutes >= 600 ? 'more than 10 hours' : `${minutes} minutes`}.
              </span>
            )}
          </div>
          {minutes !== null && minutes < 15 && <div className="text-amber-700">Storage is low: long recordings may stop early (what was recorded is kept).</div>}
          {!persistent && (
            <div className="text-amber-700" data-testid="rec-memory-note">
              This browser keeps the recording in memory: keep lessons short (≈ 15 minutes) and do not reload the page while recording.
            </div>
          )}
          {!sup.tabCheck && sup.canRecord && <div className="text-amber-700">This browser cannot confirm which tab is shared: make sure you choose this tab.</div>}
        </div>

        {last && (
          <div className="flex items-center gap-2 rounded-md border border-slate-200 px-3 py-2 text-[12.5px]" data-testid="rec-last">
            <span className="min-w-0 flex-1 truncate">
              Last recording: {last.fileName} ({formatBytes(last.size)}){!last.downloaded && <b className="text-amber-700"> not downloaded</b>}
            </span>
            <button className="text-blue-600 hover:underline" onClick={() => useEditor.getState().setDialog({ type: 'recording' })} data-testid="rec-last-open">
              Open
            </button>
          </div>
        )}
        {last && !last.downloaded && <div className="-mt-2 text-[11.5px] text-amber-700">Starting a new recording deletes the last one.</div>}
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------------------------
// Completion dialog

export function RecordingDoneDialog() {
  const close = () => useEditor.getState().setDialog(null);
  const r = useRecorder((s) => s.result);
  const [url, setUrl] = useState<string | null>(null);
  const [dims, setDims] = useState<{ w: number; h: number } | 'unknown' | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [playError, setPlayError] = useState(false);
  const preview = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    if (!r) return;
    const u = URL.createObjectURL(r.blob);
    setUrl(u);
    setDims(null);
    // The size is read by a detached element, so it never depends on the preview's layout.
    const probe = document.createElement('video');
    probe.muted = true;
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => setDims({ w: probe.videoWidth, h: probe.videoHeight });
    probe.onerror = () => setDims('unknown');
    probe.src = u;
    return () => {
      // Stop both elements loading: the stored file is replaced by the next recording.
      for (const v of [probe, preview.current]) {
        if (!v) continue;
        v.removeAttribute('src');
        v.load();
      }
      URL.revokeObjectURL(u);
    };
  }, [r?.blob]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!r) return null;
  const ext = extensionOf(r.container).toUpperCase();

  const info: [string, string, string][] = [
    ['Duration', `${r.approximate ? 'about ' : ''}${formatDuration(r.durationMs)}`, 'rec-info-duration'],
    ['Resolution', dims === 'unknown' ? 'not readable by this browser' : dims ? `${dims.w} × ${dims.h}` : '…', 'rec-info-resolution'],
    ['Frame rate', r.fps ? `up to ${r.fps} FPS (variable: frames are recorded when the page changes)` : 'not reported by the browser', 'rec-info-fps'],
    ['Format', `${formatLabel(r.mime)}, .${extensionOf(r.container)}`, 'rec-info-format'],
    ['File size', formatBytes(r.size), 'rec-info-size'],
    ['Audio', r.audio === 'none' ? 'none (video only)' : r.audio, 'rec-info-audio'],
  ];

  return (
    <Modal
      title={r.interrupted ? 'Recovered recording' : 'Recording finished'}
      onClose={close}
      width={640}
      maxHeight={92}
      testId="recording-dialog"
      footer={
        <>
          {confirmDiscard ? (
            <>
              <span className="mr-auto self-center text-[12.5px] text-red-700">Delete this recording?</span>
              <button className="btn" onClick={() => setConfirmDiscard(false)}>
                Keep
              </button>
              <button
                className="btn border-red-300 text-red-700 hover:bg-red-50"
                onClick={() => {
                  void discardResult();
                  close();
                }}
                data-testid="rec-discard-confirm"
              >
                Delete
              </button>
            </>
          ) : (
            <>
              <button className="btn mr-auto text-red-700" onClick={() => setConfirmDiscard(true)} data-testid="rec-discard">
                Discard
              </button>
              <button className="btn" onClick={close} data-testid="rec-close">
                Close
              </button>
              <button className="btn-primary" onClick={downloadResult} data-testid="rec-download">
                Download {ext}
              </button>
            </>
          )}
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[13px] text-slate-700">
        {r.note && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px] text-amber-900" data-testid="rec-note">
            {r.note}
          </div>
        )}
        {url && (
          <video
            ref={(el) => {
              // Kept after unmount (React clears object refs before effect cleanups run).
              if (el) preview.current = el;
            }}
            src={url}
            controls
            preload="metadata"
            className="max-h-[calc(46vh/var(--ui,1))] w-full rounded-md bg-slate-900"
            data-testid="rec-preview"
            onError={() => setPlayError(true)}
          />
        )}
        {playError && <div className="text-[12.5px] text-amber-700">The preview cannot play here. Download the file and open it in a video player.</div>}
        <dl className="grid grid-cols-[100px_1fr] gap-x-3 gap-y-1 text-[12.5px]">
          {info.map(([k, v, id]) => (
            <div key={k} className="contents">
              <dt className="text-slate-500">{k}</dt>
              <dd data-testid={id}>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="text-[11.5px] text-slate-500" data-testid="rec-file-name">
          {r.downloaded ? 'Downloaded as ' : 'File name: '}
          <span className="font-mono">{r.fileName}</span>
          {r.stored ? '. Kept in this browser until you discard it or record again.' : '. Held in memory: download it before closing the page.'}
        </div>
        {r.container !== 'mp4' && (
          <div className="text-[11.5px] text-amber-700">
            WebM video: plays in Chrome, Edge, Firefox and VLC. Some players (e.g. QuickTime) need MP4: record with a current Chrome or Edge to get MP4.
          </div>
        )}
      </div>
    </Modal>
  );
}

