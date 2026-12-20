// Lesson Recorder storage. While recording, chunks go to a file in the origin private file system
// (OPFS) through a worker with a synchronous access handle (written in place, flushed every chunk),
// so memory stays flat for long lessons and the part already recorded survives a reload or a
// closed tab. Browsers without it keep the chunks in memory (the dialog warns).
//
// One stored recording at a time: `<dir>/recording.<ext>` plus `<dir>/recording.json` (metadata).
// Nothing leaves the computer: no upload, no cloud.
import { STORAGE_NS } from '../persistence/storageKeys';
import { containerOf, type Container } from './capabilities';
import { patchMp4Duration } from './mp4';

export const REC_DIR = `${STORAGE_NS}-recordings`;
export const META_NAME = 'recording.json';
export const LOCK_NAME = `${STORAGE_NS}-lesson-recording`;

export interface RecordingMeta {
  version: 1;
  /** File inside REC_DIR. */
  file: string;
  mime: string;
  container: Container;
  /** Download name. */
  fileName: string;
  /** Epoch ms of the start. */
  startedAt: number;
  /** Active (unpaused) time in ms; while recording, the last periodic update. */
  durationMs: number;
  state: 'recording' | 'done';
  downloaded: boolean;
  audio: string;
  fps?: number;
}

export function parseMeta(raw: unknown): RecordingMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' ? v : null);
  const file = str(o.file);
  const mime = str(o.mime);
  const fileName = str(o.fileName);
  if (!file || !/^recording\.(mp4|webm)$/.test(file) || !mime || !fileName) return null;
  const container = containerOf(mime);
  if (!container || !file.endsWith(`.${container === 'mp4' ? 'mp4' : 'webm'}`)) return null;
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return {
    version: 1,
    file,
    mime,
    container,
    fileName: fileName.replace(/[\\/:*?"<>|]+/g, '-').slice(0, 120),
    startedAt: num(o.startedAt),
    durationMs: Math.max(0, num(o.durationMs)),
    state: o.state === 'recording' ? 'recording' : 'done',
    downloaded: o.downloaded === true,
    audio: str(o.audio) ?? '',
    fps: typeof o.fps === 'number' ? o.fps : undefined,
  };
}

/** OPFS with synchronous access handles in workers (Chrome / Edge 102+, Safari 15.2+, Firefox 111+). */
export function opfsAvailable(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.storage && typeof navigator.storage.getDirectory === 'function' && typeof Worker !== 'undefined';
}

async function recDir(create = true): Promise<FileSystemDirectoryHandle | null> {
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(REC_DIR, { create });
  } catch {
    return null;
  }
}

/** Space the browser still allows this site, in bytes (null when unknown). */
export async function freeSpace(): Promise<number | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    if (!e || typeof e.quota !== 'number') return null;
    return Math.max(0, e.quota - (e.usage ?? 0));
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Sinks

export interface Sink {
  readonly kind: 'opfs' | 'memory';
  write(b: Blob): void;
  /** Finishes writing (an MP4 gets its real duration in the header); resolves with the recording. */
  close(fix?: { durationMs: number; mp4: boolean }): Promise<Blob>;
  /** Bytes written so far. */
  size(): number;
  writeMeta(m: RecordingMeta): void;
  /** Releases everything without keeping a file. */
  abort(): Promise<void>;
}

/** The same recording with its MP4 header duration set (only the first bytes are copied). */
export async function withMp4Duration(b: Blob, durationMs: number): Promise<Blob> {
  const n = Math.min(b.size, 256 * 1024);
  const head = new Uint8Array(await b.slice(0, n).arrayBuffer());
  return patchMp4Duration(head, durationMs) ? new Blob([head, b.slice(n)], { type: b.type }) : b;
}

class MemorySink implements Sink {
  readonly kind = 'memory' as const;
  private parts: Blob[] = [];
  private n = 0;
  constructor(private mime: string) {}
  write(b: Blob) {
    this.parts.push(b);
    this.n += b.size;
  }
  async close(fix?: { durationMs: number; mp4: boolean }) {
    const all = new Blob(this.parts, { type: this.mime });
    return fix?.mp4 ? withMp4Duration(all, fix.durationMs) : all;
  }
  size() {
    return this.n;
  }
  writeMeta() {}
  async abort() {
    this.parts = [];
  }
}

type WorkerReply =
  | { op: 'opened' }
  | { op: 'written'; size: number }
  | { op: 'closed'; size: number }
  | { op: 'meta-written' }
  | { op: 'error'; of: string; name: string; message: string; quota: boolean };

class OpfsSink implements Sink {
  readonly kind = 'opfs' as const;
  private n = 0;
  private closing: ((size: number) => void) | null = null;
  constructor(
    private worker: Worker,
    private file: string,
    private mime: string,
    private onError: (message: string, quota: boolean) => void,
  ) {
    worker.onmessage = (e: MessageEvent<WorkerReply>) => {
      const m = e.data;
      if (m.op === 'written') this.n = m.size;
      else if (m.op === 'closed') {
        this.n = m.size;
        this.closing?.(m.size);
        this.closing = null;
      } else if (m.op === 'error' && m.of !== 'meta') this.onError(m.message, m.quota);
    };
  }
  write(b: Blob) {
    this.worker.postMessage({ op: 'write', blob: b });
  }
  writeMeta(m: RecordingMeta) {
    this.worker.postMessage({ op: 'meta', dir: REC_DIR, name: META_NAME, text: JSON.stringify(m) });
  }
  size() {
    return this.n;
  }
  async close(fix?: { durationMs: number; mp4: boolean }): Promise<Blob> {
    if (fix?.mp4) this.worker.postMessage({ op: 'finalize', durationMs: fix.durationMs });
    await new Promise<number>((resolve) => {
      this.closing = resolve;
      this.worker.postMessage({ op: 'close' });
    });
    // The worker runs messages in order, so every earlier write and metadata update is done.
    this.worker.terminate();
    const dir = await recDir(false);
    if (!dir) throw new Error('The recording file is no longer available.');
    const f = await (await dir.getFileHandle(this.file)).getFile();
    return f.type ? f : new Blob([f], { type: this.mime });
  }
  async abort() {
    await new Promise<void>((resolve) => {
      this.closing = () => resolve();
      this.worker.postMessage({ op: 'close' });
    });
    this.worker.terminate();
    await deleteStored();
  }
}

/** A sink for a new recording: OPFS when available (the previous stored recording is deleted
 *  first), else memory. `onError` reports write failures (quota = storage full). */
export async function openSink(mime: string, container: Container, onError: (message: string, quota: boolean) => void): Promise<Sink> {
  if (opfsAvailable()) {
    try {
      await deleteStored();
      const file = `recording.${container === 'mp4' ? 'mp4' : 'webm'}`;
      const worker = new Worker(new URL('./storageWorker.ts', import.meta.url), { type: 'module' });
      await new Promise<void>((resolve, reject) => {
        const t = setTimeout(() => reject(new Error('Storage worker did not start')), 5000);
        worker.onmessage = (e: MessageEvent<WorkerReply>) => {
          clearTimeout(t);
          if (e.data.op === 'opened') resolve();
          else reject(new Error(e.data.op === 'error' ? e.data.message : 'Storage worker failed'));
        };
        worker.onerror = () => {
          clearTimeout(t);
          reject(new Error('Storage worker failed'));
        };
        worker.postMessage({ op: 'open', dir: REC_DIR, name: file });
      }).catch((err) => {
        worker.terminate();
        throw err;
      });
      return new OpfsSink(worker, file, mime, onError);
    } catch {
      // fall through to memory
    }
  }
  return new MemorySink(mime);
}

// ---------------------------------------------------------------------------------------------
// The stored recording

export interface Stored {
  meta: RecordingMeta;
  file: Blob;
  /** Another tab of this site is recording into it right now. */
  busy: boolean;
}

/** Is another tab recording right now (Web Locks)? */
async function lockHeld(): Promise<boolean> {
  try {
    const q = await navigator.locks?.query?.();
    return !!q?.held?.some((l) => l.name === LOCK_NAME);
  } catch {
    return false;
  }
}

export async function loadStored(): Promise<Stored | null> {
  if (!opfsAvailable()) return null;
  const dir = await recDir(false);
  if (!dir) return null;
  try {
    const metaFile = await (await dir.getFileHandle(META_NAME)).getFile();
    const meta = parseMeta(JSON.parse(await metaFile.text()));
    if (!meta) return null;
    const busy = meta.state === 'recording' && (await lockHeld());
    if (busy) return { meta, file: new Blob([]), busy };
    const f = await (await dir.getFileHandle(meta.file)).getFile();
    if (!f.size) return null;
    return { meta, file: f.type ? f : new Blob([f], { type: meta.mime }), busy };
  } catch {
    return null;
  }
}

export async function writeMetaNow(m: RecordingMeta): Promise<void> {
  const dir = await recDir(true);
  if (!dir) return;
  try {
    const fh = await dir.getFileHandle(META_NAME, { create: true });
    const w = await fh.createWritable();
    await w.write(JSON.stringify(m));
    await w.close();
  } catch {
    // metadata is a convenience: the recording itself is already on disk
  }
}

/** Deletes the stored recording and its metadata (ignores files another tab holds open). */
export async function deleteStored(): Promise<void> {
  const dir = await recDir(false);
  if (!dir) return;
  for (const name of [META_NAME, 'recording.mp4', 'recording.webm']) await dir.removeEntry(name).catch(() => undefined);
}
