// V2.1.1 Educational Illustration Library: 40 icons in five categories (hand gestures,
// operations, assembly & tools, physical stimuli, human & biomedical). Same conventions as the
// v0.9.4 icons in templates.ts: a 24-unit grid, round strokes in the shape's stroke colour, `$F`
// for the main body (the shape's fill colour) and a few fixed accent colours. Pure data, no
// imports at run time: templates.ts turns each entry into a GraphicTemplate.
//
// Sources: artwork marked "Tabler" uses the path geometry of Tabler Icons (MIT License,
// Copyright (c) 2020-2026 Paweł Kuna, https://tabler.io/icons; notice in THIRD_PARTY_ASSETS.md),
// sometimes with an added fill or accent. Everything else is original artwork drawn for EEDraw.

import type { GraphicCategory, GraphicTemplate } from './templates';

export interface EduIcon {
  id: string;
  name: string;
  category: GraphicCategory;
  body: string;
  o: Partial<GraphicTemplate>;
}

const n = (v: number) => String(Math.round(v * 100) / 100);

const SKIN = '#f3d3b8';
const BLUE = '#2563eb';
const LIGHT_BLUE = '#dbeafe';
const INK = '#1f2937';
const STEEL = '#cbd5e1';
const BOARD = '#f1f5f9';

// ───────────────────────── Geometry helpers ─────────────────────────

/** A similarity transform: scale s, rotation deg (clockwise on screen), mirror, then move. */
interface Place {
  s?: number;
  deg?: number;
  mirror?: boolean;
  /** Local point that lands on (x, y). */
  at?: [number, number];
  x?: number;
  y?: number;
}
type Pt = [number, number];
const mapper = (p: Place) => {
  const s = p.s ?? 1;
  const a = ((p.deg ?? 0) * Math.PI) / 180;
  const [ax, ay] = p.at ?? [12, 12];
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  return ([x, y]: Pt): Pt => {
    let dx = (x - ax) * s;
    const dy = (y - ay) * s;
    if (p.mirror) dx = -dx;
    return [(p.x ?? ax) + dx * cos - dy * sin, (p.y ?? ay) + dx * sin + dy * cos];
  };
};

/** Parts of a figure in local coordinates, drawn in order (later parts cover earlier ones). */
type Part =
  | { cap: [number, number, number, number, number]; fill?: string }
  | { path: (string | number)[]; fill?: string }
  | { circle: [number, number, number]; fill?: string };

/** A stadium (capsule) from (x1, y1) to (x2, y2) with radius r. */
function capsule(x1: number, y1: number, x2: number, y2: number, r: number, fill: string): string {
  const len = Math.hypot(x2 - x1, y2 - y1) || 1e-6;
  const nx = (-(y2 - y1) / len) * r;
  const ny = ((x2 - x1) / len) * r;
  return `<path d="M${n(x1 + nx)} ${n(y1 + ny)}L${n(x2 + nx)} ${n(y2 + ny)}A${n(r)} ${n(r)} 0 0 0 ${n(x2 - nx)} ${n(y2 - ny)}L${n(x1 - nx)} ${n(y1 - ny)}A${n(r)} ${n(r)} 0 0 0 ${n(x1 + nx)} ${n(y1 + ny)}Z" ${fill}/>`;
}

/** Draws parts through a placement (radii scale with it; stroke widths never do). */
function figure(parts: Part[], p: Place = {}, defFill = '$F'): string {
  const m = mapper(p);
  const s = p.s ?? 1;
  return parts
    .map((q) => {
      const fill = q.fill ? `fill="${q.fill}"` : defFill;
      if ('cap' in q) {
        const [x1, y1, x2, y2, r] = q.cap;
        const a = m([x1, y1]);
        const b = m([x2, y2]);
        return capsule(a[0], a[1], b[0], b[1], r * s, fill);
      }
      if ('circle' in q) {
        const [cx, cy, r] = q.circle;
        const c = m([cx, cy]);
        return `<circle cx="${n(c[0])}" cy="${n(c[1])}" r="${n(r * s)}" ${fill}/>`;
      }
      // Path: commands M / L / C / Z with absolute points.
      let d = '';
      const t = q.path;
      for (let i = 0; i < t.length; ) {
        const cmd = t[i++] as string;
        const k = cmd === 'C' ? 3 : cmd === 'Z' ? 0 : 1;
        d += cmd;
        for (let j = 0; j < k; j++) {
          const pt = m([t[i++] as number, t[i++] as number]);
          d += `${j ? ' ' : ''}${n(pt[0])} ${n(pt[1])}`;
        }
      }
      return `<path d="${d}" ${fill}/>`;
    })
    .join('');
}

// ───────────────────────── Hands (original) ─────────────────────────

/** A right hand pointing up with the index finger; its fingertip is at (9.6, 2.85). */
const POINTING: Part[] = [
  { cap: [9.6, 4.6, 9.6, 12.8, 1.75] },
  { cap: [12.95, 10.4, 12.95, 13.6, 1.65] },
  { cap: [15.95, 11.2, 15.95, 14.2, 1.55] },
  { cap: [18.6, 12.5, 18.6, 15, 1.4] },
  { path: ['M', 7.85, 12.6, 'L', 7.85, 16.8, 'C', 7.85, 19.6, 9.6, 21.3, 12.4, 21.3, 'L', 15.6, 21.3, 'C', 18.3, 21.3, 20, 19.4, 20, 16.9, 'L', 20, 13.4, 'Z'] },
  { cap: [8.4, 16.6, 5.1, 12.7, 1.65] },
];

/** An open right hand, fingers up, palm towards the viewer. */
const OPEN: Part[] = [
  { cap: [8.6, 12.5, 8.6, 5.9, 1.45] },
  { cap: [11.65, 12.5, 11.65, 3.9, 1.5] },
  { cap: [14.65, 12.5, 14.65, 4.6, 1.5] },
  { cap: [17.55, 12.5, 17.55, 6.9, 1.4] },
  { path: ['M', 7.15, 11.8, 'L', 7.15, 16.6, 'C', 7.15, 19.6, 9.1, 21.4, 12.2, 21.4, 'L', 14.7, 21.4, 'C', 17.7, 21.4, 18.95, 19.4, 18.95, 16.5, 'L', 18.95, 11.8, 'Z'] },
  { cap: [8.2, 16.8, 4.35, 11.9, 1.55] },
];

const arrowHead = (x: number, y: number, deg: number, size = 2.6, fill = BLUE) => {
  const m = mapper({ deg, at: [0, 0], x, y });
  const p = [m([0, 0]), m([-size, -size * 0.78]), m([-size, size * 0.78])];
  return `<path d="M${p.map(([a, b]) => `${n(a)} ${n(b)}`).join('L')}Z" fill="${fill}" stroke="${fill}" stroke-width=".6"/>`;
};

/** Short motion strokes in EIM blue. */
const motion = (d: string) => `<path d="${d}" stroke="${BLUE}"/>`;

const PRESS =
  // the button: a housing and a blue cap, pressed by the finger
  `<rect x="5" y="18.6" width="14" height="3.6" rx="1.2" fill="${STEEL}"/>` +
  `<rect x="8.2" y="15.8" width="7.6" height="2.8" rx="1" fill="${BLUE}"/>` +
  figure(POINTING, { s: 0.74, deg: 180, at: [9.6, 2.85], x: 12, y: 15.1 }) +
  motion('M5.3 13.2l-1.8-.8M18.7 13.2l1.8-.8M6 10.4l-2-.2M18 10.4l2-.2');

const POINT_DOWN = figure(POINTING, { deg: 180, at: [9.6, 2.85], x: 12.2, y: 21.6 });
const POINT = figure(POINTING, { deg: 90, at: [9.6, 2.85], x: 22.1, y: 9.9 });

const PINCH =
  // thumb and index fingertips pinching a small part from above and below (side view)
  `<path d="M19.6 12.2H22.8" stroke="#64748b" stroke-width="1.2"/>` +
  `<rect x="13.2" y="9.6" width="7.6" height="5.2" rx="1" fill="#e9c99c"/>` +
  `<path d="M15.4 9.6v5.2M17.2 9.6v5.2" stroke="#b45309" stroke-width="1"/>` +
  figure([
    { path: ['M', 1.2, 6.4, 'C', 3.4, 4.6, 6.6, 4.4, 8.8, 5.4, 'L', 9.4, 19, 'C', 6.8, 20.6, 3.4, 20.2, 1.2, 18.4, 'Z'] },
    { cap: [6.4, 6, 13.6, 5.4, 1.65] },
    { cap: [13.6, 5.4, 16, 7.4, 1.6] },
    { cap: [6, 18, 13.6, 18.6, 1.7] },
    { cap: [13.6, 18.6, 16, 16.9, 1.65] },
  ]) +
  `<path d="M3.6 10.4c1.2.4 2.4.4 3.4 0M3.6 13.8c1.2.4 2.4.4 3.4 0" stroke-width="1"/>`;

const GRAB =
  // a hand gripping a cylindrical handle
  `<rect x="12.3" y="1.2" width="4" height="21.6" rx="2" fill="${STEEL}"/>` +
  figure([
    { path: ['M', 3.4, 9.2, 'C', 3.4, 7.2, 4.9, 6, 7, 6, 'L', 11.2, 6, 'L', 11.2, 18.6, 'L', 7, 18.6, 'C', 4.9, 18.6, 3.4, 17.4, 3.4, 15.4, 'Z'] },
    { cap: [9.4, 16.3, 17.2, 16.3, 1.35] },
    { cap: [9.4, 13.6, 17.6, 13.6, 1.4] },
    { cap: [9.4, 10.9, 17.6, 10.9, 1.4] },
    { cap: [9.4, 8.2, 17.1, 8.2, 1.35] },
    { cap: [5.4, 6.7, 12.6, 5.6, 1.45] },
  ]);

const TOUCH =
  // fingertips resting on a surface, with contact marks
  `<rect x="1.4" y="19.2" width="21.2" height="3.4" rx="1" fill="${STEEL}"/>` +
  figure(OPEN, { s: 0.84, deg: 180, at: [12, 12], x: 12.3, y: 9.6 }) +
  motion('M3.2 17.2l-1.4-1.2M3.6 14.8l-1.8-.4M20.8 17.2l1.4-1.2M20.4 14.8l1.8-.4');

const CLAP =
  figure(OPEN, { s: 0.68, deg: 28, at: [11.65, 3.9], x: 11.9, y: 6.6 }) +
  figure(OPEN, { s: 0.68, deg: -28, mirror: true, at: [11.65, 3.9], x: 12.1, y: 6.6 }) +
  motion('M12 1.1v2.4M7.6 2.4l1.3 1.9M16.4 2.4l-1.3 1.9');

const WAVE =
  figure(OPEN, { s: 0.86, deg: -14, at: [12, 12], x: 12, y: 12.8 }) +
  motion('M2.4 9.2a7.5 7.5 0 0 1 1.9-5M4.6 10.4a5 5 0 0 1 1.2-3.3M21.6 9.2a7.5 7.5 0 0 0-1.9-5M19.4 10.4a5 5 0 0 0-1.2-3.3');

// ───────────────────────── Assembly (original) ─────────────────────────

/** A breadboard strip with a row of holes. */
const breadboard = (y: number) =>
  `<rect x="1.4" y="${y}" width="21.2" height="${n(22.6 - y)}" rx="1.2" $F/>` +
  [4, 7.33, 10.67, 14, 17.33, 20].map((x) => `<rect x="${n(x - 0.8)}" y="${n(y + 2.2)}" width="1.6" height="1.6" fill="${INK}" stroke="none"/>`).join('');

/** A resistor whose leads end at y (in holes 7.33 and 17.33). */
const resistor = (y: number, leadEnd: number) =>
  `<path d="M7.33 ${n(leadEnd)}V${n(y)}H9.4M14.6 ${n(y)}H17.33V${n(leadEnd)}" stroke="#64748b"/>` +
  `<rect x="9" y="${n(y - 2.1)}" width="6" height="4.2" rx="1.7" fill="#e9c99c"/>` +
  `<path d="M10.8 ${n(y - 2.1)}v4.2M12.4 ${n(y - 2.1)}v4.2M13.8 ${n(y - 2.1)}v4.2" stroke="#b45309" stroke-width="1"/>`;

const INSERT = breadboard(16.2) + resistor(8.2, 14.2) + `<path d="M12 1.2v2.4" stroke="${BLUE}" stroke-width="1.8"/>` + arrowHead(12, 5.4, 90, 2.4);
const REMOVE = breadboard(16.2) + resistor(6.4, 12) + `<path d="M3.2 12.6V5.4M20.8 12.6V5.4" stroke="#ea580c" stroke-width="1.6"/>` + arrowHead(3.2, 4, -90, 2.2, '#ea580c') + arrowHead(20.8, 4, -90, 2.2, '#ea580c');

/** Dupont connectors: a male plug (red wire) and a female socket (black wire). */
const dupont = (gap: number) => {
  const m = 12 - gap / 2;
  const f = 12 + gap / 2;
  return (
    `<path d="M1.2 13.4H${n(m - 4.2)}" stroke="#dc2626" stroke-width="2.2"/>` +
    `<rect x="${n(m - 4.6)}" y="11" width="4.6" height="4.8" rx=".8" $F/>` +
    `<path d="M${n(m)} 13.4H${n(m + 2.4)}" stroke="#a16207" stroke-width="1.4"/>` +
    `<rect x="${n(f)}" y="11" width="4.6" height="4.8" rx=".8" $F/>` +
    `<path d="M${n(f + 4.6)} 13.4H22.8" stroke="${INK}" stroke-width="2.2"/>`
  );
};
const CONNECT = dupont(0) + `<path d="M4.4 6.4H9" stroke="${BLUE}" stroke-width="1.6"/>` + arrowHead(10.6, 6.4, 0, 2.2) + `<path d="M19.6 6.4H15" stroke="${BLUE}" stroke-width="1.6"/>` + arrowHead(13.4, 6.4, 180, 2.2);
const DISCONNECT = dupont(6.4) + `<path d="M8.6 6.4H4" stroke="#ea580c" stroke-width="1.6"/>` + arrowHead(2.6, 6.4, 180, 2.2, '#ea580c') + `<path d="M15.4 6.4H20" stroke="#ea580c" stroke-width="1.6"/>` + arrowHead(21.4, 6.4, 0, 2.2, '#ea580c');

const SCREWDRIVER =
  `<circle cx="4.2" cy="19.8" r="2.6" fill="${STEEL}"/><path d="M2.6 21.4l3.2-3.2" stroke-width="1.1"/>` +
  capsule(5.6, 18.4, 13.2, 10.8, 0.95, `fill="${STEEL}"`) +
  `<path d="M12.2 11.8l2.2 2.2 1.6-1.6-2.2-2.2z" fill="#64748b"/>` +
  capsule(15.6, 8.4, 20.6, 3.4, 2.7, '$F') +
  `<path d="M16.2 4.6l1.6 1.6M18.4 6.8l1.6 1.6" stroke-width="1"/>`;

const WIRE_CUTTER =
  // diagonal cutters: blades at the top cutting a copper wire, gripped handles below
  `<path d="M1.2 6.6H22.8" stroke="#c2410c" stroke-width="1.4"/>` +
  `<path d="M12 12.2 9.2 7.6C9 5.2 10 3 12 1.6 14 3 15 5.2 14.8 7.6z" fill="${STEEL}"/><path d="M12 12.2V2.4" stroke-width="1"/>` +
  `<path d="M10.8 12.8 6.4 21.8M13.2 12.8l4.4 9" stroke="#64748b" stroke-width="2.6"/>` +
  capsule(8, 18.4, 5.6, 22.2, 1.6, '$F') +
  capsule(16, 18.4, 18.4, 22.2, 1.6, '$F') +
  `<circle cx="12" cy="12.6" r="1.6" fill="${STEEL}"/>`;

const ALLIGATOR =
  // a red-booted alligator clip with toothed jaws, on its lead
  `<path d="M12.4 10.6 22.4 9.2M12.4 14.2l10 1.4" stroke="#64748b" stroke-width="1.6"/>` +
  `<path d="M14 10.4l1 1 1-1.2 1 1 1-1.2 1 1 1-1.2 1 1M14 14.4l1-1 1 1.2 1-1 1 1.2 1-1 1 1.2 1-1" stroke="#64748b" stroke-width=".9"/>` +
  `<path d="M1.2 12.4h2.6" stroke="#dc2626" stroke-width="2"/>` +
  `<path d="M3.8 10.6 7 8.4h5.8l1 2.2v3.6l-1 2.2H7l-3.2-2.2z" $F/>` +
  `<path d="M7.6 10.2v4.4M9.6 10.2v4.4" stroke-width="1"/>`;

const PROBE =
  // a multimeter test probe: needle tip, finger guard, red handle, lead
  `<path d="M2 22 8.4 15.6" stroke="#64748b" stroke-width="1.4"/>` +
  capsule(6.8, 17.2, 9.6, 14.4, 0.3, 'fill="none"') +
  capsule(7.4, 13.2, 10.8, 16.6, 1.2, `fill="${INK}"`) +
  capsule(11, 13, 17.8, 6.2, 2.5, '$F') +
  `<path d="M19.4 4.6c1.2-1.2 2-1.6 3.4-1.8" stroke="${INK}" stroke-width="1.8"/>`;

// ───────────────────────── Stimuli ─────────────────────────

const FLASHLIGHT =
  // original: a torch with its light beam
  `<path d="M13.6 8.2 22.8 3.4V20.6L13.6 15.8z" fill="#fde047" fill-opacity=".55" stroke="none"/>` +
  `<path d="M15.2 7.4l6-3.2M15.2 16.6l6 3.2M16.6 12h6" stroke="#ca8a04" stroke-width="1"/>` +
  `<rect x="1.4" y="9.6" width="8" height="4.8" rx="1.2" $F/>` +
  `<path d="M9.4 9.6 13.4 7.6v8.8l-4-2z" $F/><path d="M13.4 7.6v8.8" stroke-width="1.8"/>` +
  `<rect x="4.2" y="11.2" width="2.6" height="1.6" rx=".6" fill="${BLUE}" stroke="none"/>`;

const SOUND =
  // original: a loudspeaker radiating sound waves
  `<path d="M2 9.4h3.6L10.6 5v14l-5-4.4H2z" $F/>` +
  `<path d="M13.4 9.2a4 4 0 0 1 0 5.6M16.2 6.6a7.6 7.6 0 0 1 0 10.8M19 4a11.4 11.4 0 0 1 0 16" stroke="${BLUE}"/>`;

/** Tabler "microphone" (MIT) with a filled capsule. */
const MICROPHONE = `<path d="M9 5a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z" $F/><path d="M5 10a7 7 0 0 0 14 0M8 21h8M12 17v4"/><path d="M9 7h2M9 9.5h2" stroke-width="1"/>`;

/** Tabler "droplet" (MIT) with a fill and a highlight. */
const WATER = `<path d="M7.502 19.423c2.602 2.105 6.395 2.105 8.996 0c2.602-2.105 3.262-5.708 1.566-8.546l-4.89-7.26c-.42-.625-1.287-.803-1.936-.397a1.376 1.376 0 0 0-.41.397l-4.893 7.26c-1.695 2.838-1.035 6.441 1.567 8.546" $F/><path d="M8.6 14.6a3.4 3.4 0 0 0 2.2 3.4" stroke="#ffffff" stroke-width="1.2"/>`;

/** Tabler "wind" (MIT). */
const AIRFLOW = `<path d="M5 8h8.5a2.5 2.5 0 1 0-2.34-3.24M3 12h15.5a2.5 2.5 0 1 1-2.34 3.24M4 16h5.5a2.5 2.5 0 1 1-2.34 3.24"/>`;

/** Tabler "flame" (MIT) with a fill and an inner flame. */
const HEAT =
  `<path d="M12 10.941c2.333-3.308.167-7.823-1-8.941c0 3.395-2.235 5.299-3.667 6.706c-1.43 1.408-2.333 3.294-2.333 5.588c0 3.704 3.134 6.706 7 6.706c3.866 0 7-3.002 7-6.706c0-1.712-1.232-4.403-2.333-5.588c-2.084 3.353-3.257 3.353-4.667 2.235" $F/>` +
  `<path d="M12 19.4c-1.8 0-3-1.2-3-2.8 0-1.4 1-2.4 2-3.4.2 1.2 1 1.8 1.8 1.8.4-.6.6-1.2.6-1.8 1 .8 1.6 2 1.6 3.2 0 1.8-1.2 3-3 3z" fill="#fde047" stroke="none"/>`;

const VIBRATION =
  // original: a vibrating module with shake lines on both sides
  `<rect x="7.4" y="4" width="9.2" height="16" rx="2" $F/>` +
  `<circle cx="12" cy="12" r="2.4" fill="${STEEL}"/><path d="M12 9.6v2.4" stroke-width="1"/>` +
  `<path d="M4.6 6.2 2.8 8.4l1.8 2.4-1.8 2.4 1.8 2.4-1.8 2.2M19.4 6.2l1.8 2.2-1.8 2.4 1.8 2.4-1.8 2.4 1.8 2.2" stroke="${BLUE}"/>`;

/** Tabler "wave-sine" (MIT) on a time axis. */
const SIGNAL = `<path d="M2 12h20" stroke="#94a3b8" stroke-width="1" stroke-dasharray="1.6 1.6"/><path d="M21 12h-2c-.894 0-1.662-.857-1.761-2c-.296-3.45-.749-6-2.749-6s-2.5 3.582-2.5 8s-.5 8-2.5 8s-2.452-2.547-2.749-6c-.1-1.147-.867-2-1.763-2h-2"/>`;

// ───────────────────────── Human & biomedical ─────────────────────────

/** Tabler "man" (MIT) with a filled body. */
const STANDING = `<path d="M10 16v5M14 16v5"/><path d="M9 9h6l-1 7h-4z" $F/><path d="M5 11c1.333-1.333 2.667-2 4-2M19 11c-1.333-1.333-2.667-2-4-2"/><circle cx="12" cy="4" r="2" $F/>`;

/** Tabler "walk" (MIT) with a filled head and a motion hint. */
const WALKING = `<circle cx="13" cy="5" r="2" $F/><path d="M7 21l3-4M16 21l-2-4-3-3 1-6M6 12l2-3 4-1 3 3 3 1"/><path d="M2.4 14h2M3 17.4h2" stroke="${BLUE}" stroke-width="1.2"/>`;

/** Tabler "run" (MIT) with a filled head and motion lines. */
const RUNNING = `<circle cx="13.007" cy="5" r="2" $F/><path d="M4 17l5 1 .75-1.5M15 21v-4l-4-3 1-6M7 12V9l5-1 3 3 3 1"/><path d="M1.6 9.4h3M1.2 12.6h3.4M2.4 6.2h2.4" stroke="${BLUE}" stroke-width="1.2"/>`;

/** Tabler "ear" (MIT) with a fill. */
const EAR = `<path d="M6 10a7 7 0 1 1 13 3.6a10 10 0 0 1-2 2a8 8 0 0 0-2 3a4.5 4.5 0 0 1-6.8 1.4" $F/><path d="M10 10a3 3 0 1 1 5 2.2"/>`;

const SPEAKING =
  // original: a person in profile speaking, with sound arcs
  `<path d="M1.6 22.6c0-4.4 3-7 7.4-7s7.4 2.6 7.4 7" $F/>` +
  `<path d="M8.2 14.2c-3 0-5.2-2.4-5.2-5.6 0-3.4 2.4-5.8 5.8-5.8 2.8 0 4.8 1.8 5.2 4.4l1.2 2.4-1.2.4v1.4c0 1.6-1.2 2.8-2.8 2.8z" $F/>` +
  `<path d="M12.4 11h1.6" stroke-width="1"/>` +
  `<path d="M17.4 7.4a3.6 3.6 0 0 1 0 4.8M19.6 5.2a6.8 6.8 0 0 1 0 9.2" stroke="${BLUE}"/>`;

/** Tabler "heart" (MIT) with a fill and a pulse trace. */
const HEART = `<path d="M19.5 12.572 12 20l-7.5-7.428A5 5 0 1 1 12 6.006a5 5 0 1 1 7.5 6.572" $F/><path d="M5.4 12.6h3.2l1.4-2.6 2.2 5.2 1.6-3.4 1 .8h3.8" stroke="#ffffff" stroke-width="1.3"/>`;

const MUSCLE =
  // original: a flexed arm, biceps raised, fist up
  `<path d="M1.4 21.6H16.4C20.2 21.6 21.4 18.6 20.8 15.4L20.2 8.2C21.8 7.2 21.8 2.6 18.4 2.2H15.6C13.2 2.4 12.6 4.8 13.8 6.6L14.4 12.4C12.6 8.8 7.4 8.6 5.4 12.6L1.4 13.6Z" $F/>` +
  `<path d="M15.2 4.4h4.4M15 6.6h5" stroke-width="1"/><path d="M7.4 15.4c1.8-1.6 4.4-1.6 6 .2" stroke-width="1"/>` +
  `<path d="M5.4 7.2 3.8 5.6M8.6 5.8l-.4-2.2M11.6 6.4 13 4.6" stroke="${BLUE}" stroke-width="1.2"/>`;

/** Tabler "brain" (MIT) over a filled silhouette. */
const BRAIN =
  `<path d="M12 3.4c-2 0-3.4 1.4-3.6 3.2C6 6.8 4.4 8.6 4.6 11c-1.2 1.2-1.4 3-.6 4.4.2 2.8 2.4 5 5.2 5 1.2.8 3 .8 2.8-.2.2 1 1.6 1 2.8.2 2.8 0 5-2.2 5.2-5 .8-1.4.6-3.2-.6-4.4.2-2.4-1.4-4.2-3.8-4.4C15.4 4.8 14 3.4 12 3.4z" $F stroke="none"/>` +
  `<path d="M15.5 13a3.5 3.5 0 0 0-3.5 3.5v1a3.5 3.5 0 0 0 7 0v-1.8M8.5 13a3.5 3.5 0 0 1 3.5 3.5v1a3.5 3.5 0 0 1-7 0v-1.8M17.5 16a3.5 3.5 0 0 0 0-7h-.5M19 9.3V6.5a3.5 3.5 0 0 0-7 0M6.5 16a3.5 3.5 0 0 1 0-7h.5M5 9.3V6.5a3.5 3.5 0 0 1 7 0v10"/>`;

// ───────────────────────── Operations ─────────────────────────

/** Tabler "power", "rotate-clockwise", "rotate", "adjustments-horizontal", "repeat" (MIT). */
const POWER = `<path d="M7 6a7.75 7.75 0 1 0 10 0M12 4v8"/>`;
// Start, Pause and Slide are original.
const START = `<circle cx="12" cy="12" r="9.5" $F/><path d="M10 8.2v7.6l6-3.8z" fill="${BLUE}"/>`;
const PAUSE = `<circle cx="12" cy="12" r="9.5" $F/><path d="M9.6 8.4v7.2M14.4 8.4v7.2" stroke-width="2.2"/>`;
const ROTATE_CW = `<path d="M4.05 11a8 8 0 1 1 .5 4m-.5 5v-5h5"/>`;
const ROTATE_CCW = `<path d="M19.95 11a8 8 0 1 0-.5 4m.5 5v-5h-5"/>`;
const SLIDE =
  // original: a slide control moved along its track
  `<rect x="2" y="13.4" width="20" height="6.4" rx="3.2" $F/><rect x="12.8" y="14.4" width="7.6" height="4.4" rx="2.2" fill="${BLUE}"/>` +
  `<path d="M4.4 7.4h11" stroke="${BLUE}" stroke-width="1.6"/>` + arrowHead(18.4, 7.4, 0, 2.6);
const ADJUST = `<path d="M4 6h8M16 6h4M4 12h2M10 12h10M4 18h11M19 18h1"/><circle cx="14" cy="6" r="2" fill="${BLUE}"/><circle cx="8" cy="12" r="2" fill="${BLUE}"/><circle cx="17" cy="18" r="2" fill="${BLUE}"/>`;
const REPEAT = `<path d="M4 12V9a3 3 0 0 1 3-3h13m-3-3 3 3-3 3M20 12v3a3 3 0 0 1-3 3H4m3 3-3-3 3-3"/>`;

// ───────────────────────── The catalogue ─────────────────────────

/** Icons whose path geometry comes from Tabler Icons (MIT); the rest are original artwork. */
export const TABLER_DERIVED = [
  'op-power', 'op-rotate-cw', 'op-rotate-ccw', 'op-adjust', 'op-repeat',
  'stim-microphone', 'stim-water', 'stim-airflow', 'stim-heat', 'stim-signal',
  'bio-standing', 'bio-walking', 'bio-running', 'bio-ear', 'bio-heart', 'bio-brain',
];

const e = (id: string, name: string, category: GraphicCategory, body: string, o: Partial<GraphicTemplate>): EduIcon => ({ id, name, category, body, o });
const hand = { fill: SKIN, fillOpacity: 1 };
const op = { stroke: BLUE };

export const EDU_ICONS: EduIcon[] = [
  e('hand-press', 'Press', 'Hand Gestures', PRESS, { ...hand, tags: 'press push button finger tap click' }),
  e('hand-point-down', 'Point Down', 'Hand Gestures', POINT_DOWN, { ...hand, tags: 'point down finger here' }),
  e('hand-point', 'Point', 'Hand Gestures', POINT, { ...hand, tags: 'point finger sideways right direction' }),
  e('hand-pinch', 'Pinch', 'Hand Gestures', PINCH, { ...hand, tags: 'pinch hold thumb index small part component' }),
  e('hand-grab', 'Grab', 'Hand Gestures', GRAB, { ...hand, tags: 'grab grip hold handle fist' }),
  e('hand-touch', 'Touch', 'Hand Gestures', TOUCH, { ...hand, tags: 'touch surface contact palm sensor' }),
  e('hand-clap', 'Clap', 'Hand Gestures', CLAP, { ...hand, tags: 'clap hands sound applause' }),
  e('hand-wave', 'Wave', 'Hand Gestures', WAVE, { ...hand, tags: 'wave hello hand gesture motion' }),

  e('op-power', 'Power On / Off', 'Operation & Motion', POWER, { ...op, tags: 'power on off switch standby' }),
  e('op-start', 'Start', 'Operation & Motion', START, { ...op, fill: LIGHT_BLUE, fillOpacity: 1, tags: 'start play run begin' }),
  e('op-pause', 'Pause', 'Operation & Motion', PAUSE, { ...op, fill: LIGHT_BLUE, fillOpacity: 1, tags: 'pause hold wait' }),
  e('op-rotate-cw', 'Rotate Clockwise', 'Operation & Motion', ROTATE_CW, { ...op, tags: 'rotate clockwise turn right knob increase' }),
  e('op-rotate-ccw', 'Rotate Counterclockwise', 'Operation & Motion', ROTATE_CCW, { ...op, tags: 'rotate counterclockwise anticlockwise turn left knob decrease' }),
  e('op-slide', 'Slide', 'Operation & Motion', SLIDE, { ...op, fill: LIGHT_BLUE, fillOpacity: 1, tags: 'slide switch move along' }),
  e('op-adjust', 'Adjust', 'Operation & Motion', ADJUST, { stroke: INK, tags: 'adjust slider control tune settings level' }),
  e('op-repeat', 'Repeat', 'Operation & Motion', REPEAT, { ...op, tags: 'repeat loop again cycle' }),

  e('tool-insert', 'Insert Component', 'Assembly & Tools', INSERT, { fill: BOARD, fillOpacity: 1, tags: 'insert component breadboard place resistor assembly' }),
  e('tool-remove', 'Remove Component', 'Assembly & Tools', REMOVE, { fill: BOARD, fillOpacity: 1, tags: 'remove component breadboard pull out resistor' }),
  e('tool-connect', 'Connect Wire', 'Assembly & Tools', CONNECT, { fill: INK, fillOpacity: 1, tags: 'connect wire plug dupont jumper join' }),
  e('tool-disconnect', 'Disconnect Wire', 'Assembly & Tools', DISCONNECT, { fill: INK, fillOpacity: 1, tags: 'disconnect wire unplug dupont jumper separate' }),
  e('tool-screwdriver', 'Screwdriver', 'Assembly & Tools', SCREWDRIVER, { fill: '#f59e0b', fillOpacity: 1, tags: 'screwdriver screw tool terminal' }),
  e('tool-wire-cutter', 'Wire Cutter', 'Assembly & Tools', WIRE_CUTTER, { fill: '#dc2626', fillOpacity: 1, tags: 'wire cutter cut pliers snips tool' }),
  e('tool-alligator-clip', 'Alligator Clip', 'Assembly & Tools', ALLIGATOR, { fill: '#dc2626', fillOpacity: 1, tags: 'alligator crocodile clip lead test' }),
  e('tool-test-probe', 'Test Probe', 'Assembly & Tools', PROBE, { fill: '#dc2626', fillOpacity: 1, tags: 'test probe multimeter meter measure lead' }),

  e('stim-flashlight', 'Flashlight', 'Physical Stimuli', FLASHLIGHT, { fill: '#94a3b8', fillOpacity: 1, tags: 'flashlight torch light beam illuminate sensor' }),
  e('stim-sound', 'Sound Waves', 'Physical Stimuli', SOUND, { fill: STEEL, fillOpacity: 1, tags: 'sound waves speaker audio noise' }),
  e('stim-microphone', 'Microphone', 'Physical Stimuli', MICROPHONE, { fill: STEEL, fillOpacity: 1, tags: 'microphone mic sound audio record' }),
  e('stim-water', 'Water Drop', 'Physical Stimuli', WATER, { stroke: '#1d4ed8', fill: '#93c5fd', fillOpacity: 1, tags: 'water drop liquid moisture humidity rain' }),
  e('stim-airflow', 'Airflow', 'Physical Stimuli', AIRFLOW, { stroke: '#0284c7', tags: 'airflow air wind breath fan blow' }),
  e('stim-heat', 'Heat Source', 'Physical Stimuli', HEAT, { stroke: '#c2410c', fill: '#fb923c', fillOpacity: 1, tags: 'heat fire flame temperature hot' }),
  e('stim-vibration', 'Vibration', 'Physical Stimuli', VIBRATION, { fill: '#e2e8f0', fillOpacity: 1, tags: 'vibration shake motor buzz tilt' }),
  e('stim-signal', 'Signal Waves', 'Physical Stimuli', SIGNAL, { stroke: BLUE, tags: 'signal wave sine waveform frequency oscillation' }),

  e('bio-standing', 'Standing Person', 'Human & Biomedical', STANDING, { fill: '#93c5fd', fillOpacity: 1, tags: 'person human standing body people' }),
  e('bio-walking', 'Walking Person', 'Human & Biomedical', WALKING, { fill: INK, fillOpacity: 1, tags: 'person walking motion pir presence' }),
  e('bio-running', 'Running Person', 'Human & Biomedical', RUNNING, { fill: INK, fillOpacity: 1, tags: 'person running motion fast exercise' }),
  e('bio-ear', 'Ear', 'Human & Biomedical', EAR, { fill: SKIN, fillOpacity: 1, tags: 'ear hearing listen sound' }),
  e('bio-speaking', 'Speaking Person', 'Human & Biomedical', SPEAKING, { fill: SKIN, fillOpacity: 1, tags: 'speaking person voice talk speech' }),
  e('bio-heart', 'Heart', 'Human & Biomedical', HEART, { stroke: '#b91c1c', fill: '#f87171', fillOpacity: 1, tags: 'heart pulse ecg heartbeat cardiac' }),
  e('bio-muscle', 'Muscle / Arm', 'Human & Biomedical', MUSCLE, { fill: SKIN, fillOpacity: 1, tags: 'muscle arm biceps emg strength flex' }),
  e('bio-brain', 'Brain', 'Human & Biomedical', BRAIN, { stroke: '#9d174d', fill: '#fbcfe8', fillOpacity: 1, tags: 'brain eeg mind neuro' }),
];
