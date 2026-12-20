// Lesson Recorder: duration fix for the browser's fragmented MP4.
//
// Chrome / Edge write fragmented MP4 (ftyp, moov, then moof + mdat pairs) with a zero duration in
// the header, because the length is unknown while recording. Players then show no length and some
// cannot seek. When the recording is finished, the real duration is written into the header boxes
// that already exist (mvhd, tkhd, mdhd and mehd if present): fields of the same size, so no byte
// moves and the fragments stay untouched. Pure: works on the first bytes of the file only.

const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'mvex']);

interface Box {
  type: string;
  start: number;
  /** Start of the payload (after size / type / largesize). */
  body: number;
  end: number;
}

function boxes(b: Uint8Array, from: number, to: number): Box[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: Box[] = [];
  let off = from;
  while (off + 8 <= to) {
    let size = dv.getUint32(off);
    const type = String.fromCharCode(b[off + 4], b[off + 5], b[off + 6], b[off + 7]);
    let body = off + 8;
    if (size === 1) {
      if (off + 16 > to) break;
      size = Number(dv.getBigUint64(off + 8));
      body = off + 16;
    } else if (size === 0) size = to - off;
    if (size < 8) break;
    const end = off + size;
    // `end` may lie beyond `to` (a truncated box): callers check it.
    out.push({ type, start: off, body, end });
    if (end > to) break;
    off = end;
  }
  return out;
}

function setDur(dv: DataView, at: number, version: number, value: number, limit: number): boolean {
  if (version === 1) {
    if (at + 8 > limit) return false;
    dv.setBigUint64(at, BigInt(Math.round(value)));
  } else {
    if (at + 4 > limit) return false;
    dv.setUint32(at, Math.min(0xffffffff, Math.round(value)));
  }
  return true;
}

/**
 * Writes `durationMs` into the moov header of a fragmented MP4 (in place; `head` must contain the
 * whole moov box, which comes right after ftyp and is a few hundred bytes). Returns the number of
 * fields written, 0 when this is not an MP4 with a complete moov.
 */
export function patchMp4Duration(head: Uint8Array, durationMs: number): number {
  if (!(durationMs > 0)) return 0;
  const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const top = boxes(head, 0, head.byteLength);
  if (top[0]?.type !== 'ftyp') return 0;
  const moov = top.find((x) => x.type === 'moov');
  if (!moov || moov.end > head.byteLength) return 0;
  let movieScale = 0;
  let n = 0;
  const visit = (from: number, to: number) => {
    for (const bx of boxes(head, from, to)) {
      if (bx.end > to) return;
      const v = head[bx.body];
      const f = bx.body + 4; // after version + flags
      if (bx.type === 'mvhd') {
        movieScale = v === 1 ? dv.getUint32(f + 16) : dv.getUint32(f + 8);
        if (movieScale && setDur(dv, v === 1 ? f + 20 : f + 12, v, (durationMs * movieScale) / 1000, bx.end)) n++;
      } else if (bx.type === 'tkhd' && movieScale) {
        if (setDur(dv, v === 1 ? f + 24 : f + 16, v, (durationMs * movieScale) / 1000, bx.end)) n++;
      } else if (bx.type === 'mdhd') {
        const ts = v === 1 ? dv.getUint32(f + 16) : dv.getUint32(f + 8);
        if (ts && setDur(dv, v === 1 ? f + 20 : f + 12, v, (durationMs * ts) / 1000, bx.end)) n++;
      } else if (bx.type === 'mehd' && movieScale) {
        if (setDur(dv, f, v, (durationMs * movieScale) / 1000, bx.end)) n++;
      } else if (CONTAINERS.has(bx.type)) {
        visit(bx.body, bx.end);
      }
    }
  };
  visit(moov.body, moov.end);
  return n;
}

/** Duration in ms recorded in an MP4 header (mvhd), for tests and checks; null if not found. */
export function mp4Duration(head: Uint8Array): number | null {
  const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const moov = boxes(head, 0, head.byteLength).find((x) => x.type === 'moov');
  if (!moov) return null;
  const mvhd = boxes(head, moov.body, moov.end).find((x) => x.type === 'mvhd');
  if (!mvhd) return null;
  const v = head[mvhd.body];
  const f = mvhd.body + 4;
  const ts = v === 1 ? dv.getUint32(f + 16) : dv.getUint32(f + 8);
  const d = v === 1 ? Number(dv.getBigUint64(f + 20)) : dv.getUint32(f + 12);
  return ts ? (d * 1000) / ts : null;
}
