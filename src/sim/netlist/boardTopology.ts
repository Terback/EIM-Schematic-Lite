// Internal connections of each breadboard MODEL (V2 Milestones 6–7). Pure data + lookups.
//
// Electrical topology is defined per board model, never per hole naming alone, so boards whose
// power rails are split in the middle (common on 830-point boards) can be added later by data:
// `rails: { segments: [[1, 25], [26, 50]] }` makes each listed column range of each rail row its
// own node. Terminal strips are the five holes A–E and F–J of one column on every supported board.

import type { SymbolDef } from '../../types';

export type RailTopology =
  /** Each rail row (TN / TP / BN / BP) is one node over the whole board. */
  | 'continuous'
  /** Each rail row is split into these inclusive column ranges (one node per range). */
  | { segments: [number, number][] };

export interface BoardTopology {
  rails: RailTopology;
  /** Where the topology comes from. */
  source: string;
  /** True when it is an assumption still to be confirmed on the physical board. */
  provisional: boolean;
}

const FRITZING = 'Fritzing bus data (fritzing-parts 27535f2, data only)';

/**
 * Supported board models. Both follow the Fritzing boards our hole layout is based on, whose rails
 * run the whole length. That the EIM breadboard has continuous rails too is the owner's
 * provisional layout assumption (2026-12-19), to be confirmed on the physical board.
 */
export const BOARD_TOPOLOGY: Readonly<Record<string, BoardTopology>> = {
  'bb-half-400': { rails: 'continuous', source: `${FRITZING}: core/Half_breadboard_v2.fzp, 4 rail buses of 25 holes`, provisional: true },
  'bb-full-830': { rails: 'continuous', source: `${FRITZING}: core/breadboard2.fzp (RSR 03MB102), 4 rail buses of 50 holes`, provisional: true },
};

/** Base model id of a board symbol: an embedded older copy (`<id>--earlier`, `-2` …) is the same model. */
export const boardModelId = (symbolId: string) => symbolId.replace(/--earlier(-\d+)?$/, '');

/** Topology of a board symbol, or null for an unknown model (its holes are then not joined). */
export function boardTopology(sym: Pick<SymbolDef, 'id'>): BoardTopology | null {
  return BOARD_TOPOLOGY[boardModelId(sym.id)] ?? null;
}

/**
 * Node (strip) id of a hole on a board with this topology: `AE12` / `FJ12` for the five-hole
 * strips of column 12, `TN` for a continuous rail row, `TN:1-25` for one segment of a split rail;
 * null for a hole id that is not a hole of such a board (or a rail column outside every segment).
 */
export function stripOfHole(holeId: string, topo: BoardTopology = BOARD_TOPOLOGY['bb-half-400']): string | null {
  const rail = /^(TN|TP|BN|BP)(\d+)$/.exec(holeId);
  if (rail) {
    if (topo.rails === 'continuous') return rail[1];
    const col = Number(rail[2]);
    const seg = topo.rails.segments.find(([a, b]) => col >= a && col <= b);
    return seg ? `${rail[1]}:${seg[0]}-${seg[1]}` : null;
  }
  const t = /^([A-J])(\d+)$/.exec(holeId);
  if (!t) return null;
  return `${t[1] <= 'E' ? 'AE' : 'FJ'}${t[2]}`;
}

/** Plain-language name of a strip id ("column 12, rows A–E", "rail TN (top)", "rail BP (bottom), columns 1–25"). */
export function stripName(strip: string): string {
  const m = /^(AE|FJ)(\d+)$/.exec(strip);
  if (m) return `column ${m[2]}, rows ${m[1] === 'AE' ? 'A–E' : 'F–J'}`;
  // Rails by their hole-id row (the printed + / − markings are not interpreted).
  const r = /^((T|B)(N|P))(?::(\d+)-(\d+))?$/.exec(strip);
  if (r) return `rail ${r[1]} (${r[2] === 'T' ? 'top' : 'bottom'})${r[4] ? `, columns ${r[4]}–${r[5]}` : ''}`;
  return strip;
}
