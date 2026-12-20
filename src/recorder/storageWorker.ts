/// <reference lib="webworker" />
// Lesson Recorder storage worker: writes recorder chunks straight into a file of the origin
// private file system (OPFS) with a synchronous access handle. Writes go to the file in place and
// are flushed after every chunk, so the data written so far stays on disk if the page is closed
// or reloaded (a `createWritable` stream would keep it in a swap file until close).
//
// Messages (one at a time, in order):
//   { op: 'open', dir, name }          → { op: 'opened' }
//   { op: 'write', blob }              → { op: 'written', size }
//   { op: 'finalize', durationMs }     → { op: 'finalized', fields }  (MP4 header duration)
//   { op: 'close' }                    → { op: 'closed', size }
//   { op: 'meta', name, text }         → { op: 'meta-written' }
// Any failure → { op: 'error', name, message, quota }.

import { patchMp4Duration } from './mp4';

interface SyncHandle {
  write(buf: ArrayBuffer | ArrayBufferView, opts?: { at?: number }): number;
  read(buf: ArrayBufferView, opts?: { at?: number }): number;
  flush(): void;
  close(): void;
  truncate(n: number): void;
  getSize(): number;
}
interface FileHandleSync {
  createSyncAccessHandle(): Promise<SyncHandle>;
}

type Msg =
  | { op: 'open'; dir: string; name: string }
  | { op: 'write'; blob: Blob }
  | { op: 'finalize'; durationMs: number }
  | { op: 'close' }
  | { op: 'meta'; dir: string; name: string; text: string };

let handle: SyncHandle | null = null;
let size = 0;
let failed = false;
let queue: Promise<void> = Promise.resolve();

const post = (m: unknown) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

async function dirOf(name: string): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(name, { create: true });
}

async function writeSync(dir: string, name: string, text: string) {
  const fh = (await (await dirOf(dir)).getFileHandle(name, { create: true })) as unknown as FileHandleSync;
  const h = await fh.createSyncAccessHandle();
  try {
    const buf = new TextEncoder().encode(text);
    h.truncate(0);
    h.write(buf, { at: 0 });
    h.flush();
  } finally {
    h.close();
  }
}

async function run(m: Msg) {
  switch (m.op) {
    case 'open': {
      failed = false;
      const fh = (await (await dirOf(m.dir)).getFileHandle(m.name, { create: true })) as unknown as FileHandleSync;
      handle = await fh.createSyncAccessHandle();
      handle.truncate(0);
      size = 0;
      post({ op: 'opened' });
      return;
    }
    case 'write': {
      if (!handle || failed) return;
      const buf = new Uint8Array(await m.blob.arrayBuffer());
      let at = 0;
      while (at < buf.byteLength) {
        const n = handle.write(buf.subarray(at), { at: size + at });
        if (n <= 0) throw new DOMException('The recording could not be written (storage full?).', 'QuotaExceededError');
        at += n;
      }
      size += buf.byteLength;
      handle.flush();
      post({ op: 'written', size });
      return;
    }
    case 'finalize': {
      if (!handle || failed) return post({ op: 'finalized', fields: 0 });
      const head = new Uint8Array(Math.min(size, 256 * 1024));
      handle.read(head, { at: 0 });
      const fields = patchMp4Duration(head, m.durationMs);
      if (fields) {
        handle.write(head, { at: 0 });
        handle.flush();
      }
      post({ op: 'finalized', fields });
      return;
    }
    case 'close': {
      if (handle) {
        try {
          handle.flush();
        } finally {
          handle.close();
          handle = null;
        }
      }
      post({ op: 'closed', size });
      return;
    }
    case 'meta':
      await writeSync(m.dir, m.name, m.text);
      post({ op: 'meta-written' });
      return;
  }
}

self.onmessage = (e: MessageEvent<Msg>) => {
  const m = e.data;
  queue = queue.then(
    () =>
      run(m).catch((err: unknown) => {
        const name = err instanceof DOMException ? err.name : err instanceof Error ? err.name : 'Error';
        const message = err instanceof Error ? err.message : String(err);
        if (m.op === 'write') failed = true;
        post({ op: 'error', of: m.op, name, message, quota: name === 'QuotaExceededError' });
        if (m.op === 'close') post({ op: 'closed', size });
      }),
  );
};
