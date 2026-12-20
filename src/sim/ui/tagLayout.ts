// Probe tag layout (V2, pure): the same geometry for the editor overlay and the results export.
import type { Point } from '../../types';

/** Tag box (world units) for an anchor, text and offset: the same geometry `Tag` draws. */
export function tagRect(at: Point, text: string, z: number, off?: Point) {
  const w = (text.length * 6.3 + 10) / z;
  const h = 16 / z;
  return { x: at.x + 6 / z + (off?.x ?? 0), y: at.y - h - 6 / z + (off?.y ?? 0), w, h };
}

type Box = { x: number; y: number; w: number; h: number };
const hits = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Automatic tag offsets so probe tags do not cover each other (display only, never saved): in
 * probe order, a tag that overlaps one already placed moves up a row at a time to the nearest
 * free place: only upwards, away from the part it labels (a tag moved down would cover parts and
 * catch their drags). A tag the user dragged (`tagOffset`) stays where it was put.
 */
export function placeTags(tags: { at: Point; text: string; off?: Point }[], z: number): (Point | undefined)[] {
  const placed: Box[] = [];
  return tags.map((t) => {
    if (t.off) {
      placed.push(tagRect(t.at, t.text, z, t.off));
      return t.off;
    }
    const step = 18 / z;
    for (let k = 0; k <= 12; k++) {
      const dy = -k * step;
      const off = dy ? { x: 0, y: dy } : undefined;
      const r = tagRect(t.at, t.text, z, off);
      if (!placed.some((p) => hits(p, r))) {
        placed.push(r);
        return off;
      }
    }
    placed.push(tagRect(t.at, t.text, z));
    return undefined;
  });
}

