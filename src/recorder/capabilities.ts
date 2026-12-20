// Lesson Recorder (V2.1): pure helpers. Format choice, output size, bit rates, file names and
// time formatting. No DOM access here: the browser is passed in (`isTypeSupported`) so the
// choices are unit-tested.

export type Resolution = '720p' | '1080p' | '1440p' | 'original';
export const RESOLUTIONS: Resolution[] = ['720p', '1080p', '1440p', 'original'];
export const RESOLUTION_LABELS: Record<Resolution, string> = {
  '720p': '720p (1280 × 720)',
  '1080p': '1080p (1920 × 1080)',
  '1440p': '1440p (2560 × 1440)',
  original: 'Original (tab size)',
};
/** The box each preset fits the tab into (aspect ratio kept, never enlarged). */
export const RESOLUTION_BOX: Record<Exclude<Resolution, 'original'>, { w: number; h: number }> = {
  '720p': { w: 1280, h: 720 },
  '1080p': { w: 1920, h: 1080 },
  '1440p': { w: 2560, h: 1440 },
};

export type FrameRate = 30 | 60;
export const FRAME_RATES: FrameRate[] = [30, 60];

export type Countdown = 0 | 3 | 5;
export const COUNTDOWNS: Countdown[] = [0, 3, 5];

export interface RecorderSettings {
  resolution: Resolution;
  fps: FrameRate;
  countdown: Countdown;
  mic: boolean;
  /** Microphone device id ('' = the browser's default). */
  micDevice: string;
  /** Microphone volume, 0–200 % (100 = unchanged). */
  micVolume: number;
  tabAudio: boolean;
}

export const DEFAULT_SETTINGS: RecorderSettings = {
  resolution: '1080p',
  fps: 30,
  countdown: 3,
  mic: true,
  micDevice: '',
  micVolume: 100,
  tabAudio: false,
};

/** Settings from untrusted stored JSON (anything unknown falls back to the default). */
export function parseSettings(raw: unknown): RecorderSettings {
  const s = { ...DEFAULT_SETTINGS };
  if (!raw || typeof raw !== 'object') return s;
  const o = raw as Record<string, unknown>;
  if (typeof o.resolution === 'string' && (RESOLUTIONS as string[]).includes(o.resolution)) s.resolution = o.resolution as Resolution;
  if (o.fps === 30 || o.fps === 60) s.fps = o.fps;
  if (o.countdown === 0 || o.countdown === 3 || o.countdown === 5) s.countdown = o.countdown;
  if (typeof o.mic === 'boolean') s.mic = o.mic;
  if (typeof o.micDevice === 'string' && o.micDevice.length < 512) s.micDevice = o.micDevice;
  if (typeof o.micVolume === 'number' && Number.isFinite(o.micVolume)) s.micVolume = Math.max(0, Math.min(200, Math.round(o.micVolume)));
  if (typeof o.tabAudio === 'boolean') s.tabAudio = o.tabAudio;
  return s;
}

// ---------------------------------------------------------------------------------------------
// Container / codec choice

/** MP4 (H.264 + AAC) first, then WebM. Tried in order; the browser decides (`isTypeSupported`).
 *  `avc3` (H.264 parameter sets inside the stream) comes first: Chrome / Edge may reconfigure the
 *  encoder during a long recording, which corrupts the rest of an `avc1` file (the browser says so
 *  in the console); `avc3` files stay valid and play in common players. */
export const MP4_AV = ['video/mp4;codecs=avc3.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4;codecs=avc1.4D401F,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4'];
export const MP4_V = ['video/mp4;codecs=avc3.42E01F', 'video/mp4;codecs=avc1.42E01F', 'video/mp4;codecs=avc1.4D401F', 'video/mp4;codecs=avc1', 'video/mp4'];
export const WEBM_AV = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
export const WEBM_V = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];

export type Container = 'mp4' | 'webm';

export interface FormatChoice {
  mime: string;
  container: Container;
}

/** The first supported candidate, MP4 before WebM; null when the browser can record neither. */
export function pickFormat(isTypeSupported: (t: string) => boolean, audio: boolean): FormatChoice | null {
  const list = audio ? [...MP4_AV, ...WEBM_AV] : [...MP4_V, ...WEBM_V];
  for (const mime of list) {
    let ok = false;
    try {
      ok = isTypeSupported(mime);
    } catch {
      ok = false;
    }
    if (ok) return { mime, container: containerOf(mime) ?? 'webm' };
  }
  return null;
}

/** The container of a MIME type as the recorder reports it, or null for anything else. */
export function containerOf(mime: string): Container | null {
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base === 'video/mp4' || base === 'audio/mp4') return 'mp4';
  if (base === 'video/webm' || base === 'audio/webm') return 'webm';
  return null;
}

/** File extension for the ACTUAL container (never .mp4 for WebM data). */
export const extensionOf = (c: Container) => (c === 'mp4' ? 'mp4' : 'webm');

/** "MP4 (H.264 + AAC)" etc. from a recorder MIME type. */
export function formatLabel(mime: string): string {
  const c = containerOf(mime);
  const codecs = /codecs=([^;]+)/i.exec(mime)?.[1].replace(/"/g, '').toLowerCase() ?? '';
  const v = /avc1|avc3|h264/.test(codecs) ? 'H.264' : /vp9|vp09/.test(codecs) ? 'VP9' : /vp8/.test(codecs) ? 'VP8' : /av01|av1/.test(codecs) ? 'AV1' : '';
  const a = /mp4a|aac/.test(codecs) ? 'AAC' : /opus/.test(codecs) ? 'Opus' : '';
  const name = c === 'mp4' ? 'MP4' : c === 'webm' ? 'WebM' : mime.split(';')[0];
  const parts = [v, a].filter(Boolean);
  return parts.length ? `${name} (${parts.join(' + ')})` : name;
}

// ---------------------------------------------------------------------------------------------
// Size and bit rate

/** The output size for a source of srcW × srcH: fitted into the preset box, never enlarged, aspect
 *  ratio kept, even sides (encoders need them). */
export function fitResolution(srcW: number, srcH: number, res: Resolution): { w: number; h: number } {
  const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
  if (srcW <= 0 || srcH <= 0) return { w: 0, h: 0 };
  if (res === 'original') return { w: even(srcW), h: even(srcH) };
  const box = RESOLUTION_BOX[res];
  const k = Math.min(1, box.w / srcW, box.h / srcH);
  return { w: even(srcW * k), h: even(srcH * k) };
}

/** Video bit rate (bits/s): about 4 Mbit/s at 1080p 30 fps, scaled by pixels and frame rate. Screen
 *  content is mostly still, so this keeps text sharp without huge files. */
export function videoBitrate(w: number, h: number, fps: number): number {
  const px = Math.max(1, w * h);
  const base = 4_000_000 * Math.pow(px / (1920 * 1080), 0.75) * (fps > 30 ? 1.5 : 1);
  return Math.round(Math.max(1_500_000, Math.min(16_000_000, base)) / 100_000) * 100_000;
}

export const AUDIO_BITRATE = 128_000;

/** Approximate bytes per minute (upper bound: still screens need much less). */
export const bytesPerMinute = (videoBps: number, audio: boolean) => ((videoBps + (audio ? AUDIO_BITRATE : 0)) * 60) / 8;

/** The box (max width / height) to request from the browser for a preset (null = no limit). */
export const captureBox = (res: Resolution) => (res === 'original' ? null : RESOLUTION_BOX[res]);

// ---------------------------------------------------------------------------------------------
// Names and time

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** Project name usable in a file name ('' when there is none). */
export function projectSlug(fileName: string | null | undefined): string {
  if (!fileName) return '';
  const base = fileName.replace(/\.schematic\.json$/i, '').replace(/\.json$/i, '');
  return base
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 _-]+/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 40);
}

/** `EEDraw-Lesson-2026-12-19-180000[-Project].mp4` (local time of the recording start). */
export function recordingFileName(start: Date, container: Container, project?: string | null, product = 'EEDraw'): string {
  const d = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}-${pad(start.getHours())}${pad(start.getMinutes())}${pad(start.getSeconds())}`;
  const p = projectSlug(project);
  const prod = product.replace(/[^A-Za-z0-9-]+/g, '') || 'EEDraw';
  return `${prod}-Lesson-${d}${p ? `-${p}` : ''}.${extensionOf(container)}`;
}

/** 0:07, 12:34, 1:02:03. */
export function formatDuration(ms: number): string {
  const t = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** Active recording time: wall time minus pauses (all in ms). */
export function activeTime(startedAt: number, now: number, pausedTotal: number, pausedSince: number | null): number {
  return Math.max(0, now - startedAt - pausedTotal - (pausedSince === null ? 0 : now - pausedSince));
}

// ---------------------------------------------------------------------------------------------
// Capture checks

export type SurfaceCheck = { ok: true } | { ok: false; reason: 'not-tab' | 'other-tab' };

/** Only the EEDraw tab may be recorded. `surface` = track settings' displaySurface (undefined when
 *  the browser does not say); `ours` = every capture handle this page has set (the browser may
 *  still report an earlier one for a moment); `handle` = the captured page's capture handle when
 *  the browser exposes it (undefined = API missing, null = none seen); `self` = the Region Capture
 *  test (true = this tab, false = cropTo refused, null = not available). */
export function checkSurface(surface: string | undefined, ours: readonly string[], handle: { handle?: string } | null | undefined, self: boolean | null = null): SurfaceCheck {
  if (surface !== 'browser') return { ok: false, reason: 'not-tab' };
  // Region Capture proved it (cropTo works only on a capture of this very tab).
  if (self === true) return { ok: true };
  if (handle?.handle && ours.includes(handle.handle)) return { ok: true };
  if (self === false) return { ok: false, reason: 'other-tab' };
  if (ours.length && handle !== undefined) return { ok: false, reason: 'other-tab' };
  return { ok: true };
}

export const SURFACE_MESSAGES: Record<'not-tab' | 'other-tab', string> = {
  'not-tab':
    'Only the EEDraw tab can be recorded. A window or the whole screen was selected, or this browser cannot share a single tab. Start again and choose “This tab” (the EEDraw tab).',
  'other-tab': 'A different browser tab was selected. Only this EEDraw tab can be recorded: start again and choose “This tab”.',
};
