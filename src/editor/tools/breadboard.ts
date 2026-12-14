// Breadboard assemblies (pure document operations, no DOM).
//
// - Footprint fitting: a part snaps to a board only when EVERY pin lands exactly on a hole of
//   that board (one translation for the whole footprint; nothing is stretched).
// - Attachment: ComponentInstance.mount = { board, hole of pin 1 }; Shape / TextItem .mount =
//   board id (explicit "Attach to breadboard" only, never inferred from overlap). Attachable
//   parts (development Board Views) take an explicit mount { board } without a hole.
// - pruneMounts (run by store.commit): a seated part's mount survives only while every pin still
//   sits on a hole of that board; explicit mounts (annotations, attachable parts) survive while
//   the board exists.
// - Assembly: a board plus its mounted parts, its attached annotations and the wires whose two
//   ends both sit on the assembly (holes or mounted parts' pins). Moving / rotating a board moves
//   the whole assembly; wires with one end on it follow that end (rubber-banding).
// Geometry only: no electrical meaning (no strips, nets or rules).

import type { ComponentInstance, Point, SchematicDoc, SymbolDef } from '../../types';
import type { GetSym } from './docOps';
import { pinWorldPositions } from '../geometry/bounds';
import { localToWorld, worldToLocal } from '../geometry/orientation';
import { pointKey } from '../geometry/snap';
import { holeAt, isAttachable, isBreadboard, isMountable, breadboardKind, mountPinIndices } from '../../library/breadboard';
import { holeAtLocal, PITCH } from '../../library/breadboard/geometry';

export interface BoardFit {
  /** Translation to apply to the part. */
  d: Point;
  board: string;
  /** Hole of the part's first footprint pin after the translation. */
  hole: string;
  /** World positions of the holes the pins land in. */
  holes: Point[];
}

/**
 * Best breadboard fit for a part placed as `c`: the smallest translation (≤ tol) that puts every
 * pin exactly on a hole of one board. Boards in `exclude` are ignored.
 */
/** Physical size only: a resized part (or board) never seats, so footprints stay true to scale. */
const trueSize = (c: ComponentInstance) => (c.scale ?? 1) === 1;

/** World positions of the pins that go into holes (the insertion footprint, else every pin). */
export function mountPinPositions(c: ComponentInstance, sym: SymbolDef): Point[] {
  const all = pinWorldPositions(c, sym);
  return mountPinIndices(sym).map((i) => all[i]);
}

export function boardFit(doc: SchematicDoc, c: ComponentInstance, sym: SymbolDef, getSym: GetSym, tol: number, exclude?: Set<string>): BoardFit | null {
  if (!isMountable(sym) || !sym.pins.length || !trueSize(c)) return null;
  const pins = mountPinPositions(c, sym);
  if (!pins.length) return null;
  let best: BoardFit | null = null;
  let bestD = Infinity;
  for (const b of doc.components) {
    if (exclude?.has(b.id) || b.id === c.id || !trueSize(b)) continue;
    const bs = getSym(b.symbolId);
    const kind = breadboardKind(bs);
    if (!kind) continue;
    // Candidate holes for pin 1: the lattice points around it (holes are on the 10-unit lattice).
    const l = worldToLocal(pins[0], b);
    const gx = Math.round(l.x / PITCH) * PITCH;
    const gy = Math.round(l.y / PITCH) * PITCH;
    for (let ix = -1; ix <= 1; ix++) {
      for (let iy = -1; iy <= 1; iy++) {
        const h = holeAtLocal(kind, { x: gx + ix * PITCH, y: gy + iy * PITCH });
        if (!h) continue;
        const hw = localToWorld(h, b);
        const d = { x: hw.x - pins[0].x, y: hw.y - pins[0].y };
        const dist = Math.hypot(d.x, d.y);
        if (dist > tol || dist >= bestD) continue;
        const holes: Point[] = [];
        let ok = true;
        for (const p of pins) {
          const q = { x: p.x + d.x, y: p.y + d.y };
          const hh = holeAt(b, bs, q);
          if (!hh) {
            ok = false;
            break;
          }
          holes.push(localToWorld(hh, b));
        }
        if (ok) {
          best = { d: { x: round2(d.x), y: round2(d.y) }, board: b.id, hole: h.id, holes };
          bestD = dist;
        }
      }
    }
  }
  return best;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * The board and hole of the first footprint pin if every footprint pin of `c` (every pin when the
 * symbol declares no footprint) sits exactly on holes of one board.
 */
export function seatedOn(doc: SchematicDoc, c: ComponentInstance, getSym: GetSym, preferBoard?: string): { board: string; hole: string } | null {
  const sym = getSym(c.symbolId);
  if (!isMountable(sym) || !sym.pins.length || !trueSize(c)) return null;
  const pins = mountPinPositions(c, sym);
  if (!pins.length) return null;
  const boards = doc.components.filter((b) => b.id !== c.id && trueSize(b) && isBreadboard(getSym(b.symbolId)));
  boards.sort((a, b) => (a.id === preferBoard ? -1 : b.id === preferBoard ? 1 : 0));
  for (const b of boards) {
    const bs = getSym(b.symbolId);
    const first = holeAt(b, bs, pins[0]);
    if (first && pins.every((p) => holeAt(b, bs, p))) return { board: b.id, hole: first.id };
  }
  return null;
}

/**
 * Keep attachments consistent (called on every commit): parts keep their mount only while every
 * pin is on a hole of that board (the hole id follows pin 1); annotations keep theirs while the
 * board exists. Returns `doc` itself when nothing changes.
 */
export function pruneMounts(doc: SchematicDoc, getSym: GetSym): SchematicDoc {
  const anyMount = doc.components.some((c) => c.mount) || (doc.shapes ?? []).some((s) => s.mount) || doc.texts.some((t) => t.mount);
  if (!anyMount) return doc;
  const boards = new Set(doc.components.filter((c) => isBreadboard(getSym(c.symbolId))).map((c) => c.id));
  let changed = false;
  const components = doc.components.map((c) => {
    if (!c.mount) return c;
    if (!c.mount.hole && boards.has(c.mount.board) && isAttachable(getSym(c.symbolId))) return c;
    const seat = boards.has(c.mount.board) ? seatedOn(doc, c, getSym, c.mount.board) : null;
    if (seat && seat.board === c.mount.board) {
      if (seat.hole === c.mount.hole) return c;
      changed = true;
      return { ...c, mount: seat };
    }
    changed = true;
    const { mount: _m, ...rest } = c;
    return rest;
  });
  const shapes = (doc.shapes ?? []).map((s) => {
    if (!s.mount || boards.has(s.mount)) return s;
    changed = true;
    const { mount: _m, ...rest } = s;
    return rest;
  });
  const texts = doc.texts.map((t) => {
    if (!t.mount || boards.has(t.mount)) return t;
    changed = true;
    const { mount: _m, ...rest } = t;
    return rest;
  });
  return changed ? { ...doc, components, shapes, texts } : doc;
}

/**
 * Attach (or detach) parts in `ids` according to where they now sit: a mountable part whose pins
 * all land on one board's holes is mounted on it; otherwise its mount is removed.
 */
export function settleMounts(doc: SchematicDoc, ids: Iterable<string>, getSym: GetSym): SchematicDoc {
  const s = new Set(ids);
  let changed = false;
  const components = doc.components.map((c) => {
    if (!s.has(c.id)) return c;
    // An explicit attachment stays until Detach (pruneMounts drops it if the board goes).
    if (c.mount && !c.mount.hole) return c;
    const seat = seatedOn(doc, c, getSym, c.mount?.board);
    if (seat) {
      if (c.mount && c.mount.board === seat.board && c.mount.hole === seat.hole) return c;
      changed = true;
      return { ...c, mount: seat };
    }
    if (!c.mount) return c;
    changed = true;
    const { mount: _m, ...rest } = c;
    return rest;
  });
  return changed ? { ...doc, components } : doc;
}

/** World anchor keys of an assembly: holes of the boards and pins of their mounted parts. */
function assemblyAnchorKeys(doc: SchematicDoc, boards: Set<string>, members: Set<string>, getSym: GetSym): Set<string> {
  const keys = new Set<string>();
  for (const c of doc.components) {
    if (boards.has(c.id) || members.has(c.id)) for (const p of pinWorldPositions(c, getSym(c.symbolId))) keys.add(pointKey(p));
  }
  return keys;
}

/**
 * Expand a target set to whole assemblies: for every breadboard in `ids`, add its mounted parts,
 * attached annotations and the wires lying entirely on the assembly (both ends on its holes or
 * mounted parts' pins). Returns the input set itself when it contains no breadboard.
 */
export function withAssemblies(doc: SchematicDoc, ids: Set<string>, getSym: GetSym): Set<string> {
  const boards = new Set(doc.components.filter((c) => ids.has(c.id) && isBreadboard(getSym(c.symbolId))).map((c) => c.id));
  if (!boards.size) return ids;
  const out = new Set(ids);
  const members = new Set<string>();
  for (const c of doc.components) {
    if (c.mount && boards.has(c.mount.board)) {
      out.add(c.id);
      members.add(c.id);
    }
  }
  for (const s of doc.shapes ?? []) if (s.mount && boards.has(s.mount)) out.add(s.id);
  for (const t of doc.texts) if (t.mount && boards.has(t.mount)) out.add(t.id);
  const keys = assemblyAnchorKeys(doc, boards, members, getSym);
  for (const w of doc.wires) if (keys.has(pointKey(w.a)) && keys.has(pointKey(w.b))) out.add(w.id);
  return out;
}

/** Does the set contain a breadboard? */
export function hasBoard(doc: SchematicDoc, ids: Set<string>, getSym: GetSym): boolean {
  return doc.components.some((c) => ids.has(c.id) && isBreadboard(getSym(c.symbolId)));
}

/** Attach annotations (shapes / free texts in `ids`) to `board`; detach when board is null. */
export function attachAnnotations(doc: SchematicDoc, ids: Set<string>, board: string | null): SchematicDoc {
  const shapes = (doc.shapes ?? []).map((s) => {
    if (!ids.has(s.id)) return s;
    if (board) return s.mount === board ? s : { ...s, mount: board };
    if (!s.mount) return s;
    const { mount: _m, ...rest } = s;
    return rest;
  });
  const texts = doc.texts.map((t) => {
    if (!ids.has(t.id) || t.kind !== 'text') return t;
    if (board) return t.mount === board ? t : { ...t, mount: board };
    if (!t.mount) return t;
    const { mount: _m, ...rest } = t;
    return rest;
  });
  return { ...doc, shapes, texts };
}

/**
 * Attach the attachable parts in `ids` (development boards, modules, MEGO Dual) to `board` without
 * moving them. A part already attached elsewhere (or seated on another board) changes board.
 */
export function attachParts(doc: SchematicDoc, ids: Set<string>, board: string, getSym: GetSym): SchematicDoc {
  let changed = false;
  const components = doc.components.map((c) => {
    if (!ids.has(c.id) || c.id === board || !isAttachable(getSym(c.symbolId))) return c;
    if (c.mount?.board === board) return c; // already on it (attached or seated)
    changed = true;
    return { ...c, mount: { board } };
  });
  return changed ? { ...doc, components } : doc;
}

/** Detach parts in `ids` from their boards without moving them. */
export function detachParts(doc: SchematicDoc, ids: Set<string>): SchematicDoc {
  return {
    ...doc,
    components: doc.components.map((c) => {
      if (!ids.has(c.id) || !c.mount) return c;
      const { mount: _m, ...rest } = c;
      return rest;
    }),
  };
}

/** Is the point on some breadboard hole (for editor hints)? */
export function holeUnder(doc: SchematicDoc, p: Point, getSym: GetSym, tol: number): { board: ComponentInstance; at: Point; name: string } | null {
  for (let i = doc.components.length - 1; i >= 0; i--) {
    const b = doc.components[i];
    const bs = getSym(b.symbolId);
    const kind = breadboardKind(bs);
    if (!kind) continue;
    const l = worldToLocal(p, b);
    const g = { x: Math.round(l.x / PITCH) * PITCH, y: Math.round(l.y / PITCH) * PITCH };
    const h = holeAtLocal(kind, g);
    if (!h) continue;
    const at = localToWorld(h, b);
    if (Math.abs(at.x - p.x) <= tol && Math.abs(at.y - p.y) <= tol) return { board: b, at, name: h.name };
  }
  return null;
}

