// Small helpers to author symbol body markup in symbol-local coordinates.
// All strokes inherit currentColor from the renderer; solid fills use fill="currentColor".

const n = (v: number) => String(Math.round(v * 100) / 100);

export function line(x1: number, y1: number, x2: number, y2: number): string {
  return `<line x1="${n(x1)}" y1="${n(y1)}" x2="${n(x2)}" y2="${n(y2)}"/>`;
}

export function poly(points: [number, number][], closed = false, filled = false): string {
  const pts = points.map(([x, y]) => `${n(x)},${n(y)}`).join(' ');
  const fill = filled ? ' fill="currentColor"' : '';
  return closed ? `<polygon points="${pts}"${fill}/>` : `<polyline points="${pts}"${fill}/>`;
}

export function rect(x: number, y: number, w: number, h: number): string {
  return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}"/>`;
}

export function circle(cx: number, cy: number, r: number, filled = false): string {
  const fill = filled ? ' fill="currentColor"' : '';
  return `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}"${fill}/>`;
}

export function path(d: string, filled = false): string {
  return `<path d="${d}"${filled ? ' fill="currentColor"' : ''}/>`;
}

/** Filled arrowhead with its tip at (tx, ty), pointing away from (fx, fy). */
export function arrowHead(fx: number, fy: number, tx: number, ty: number, len = 6, half = 2.5): string {
  const dx = tx - fx;
  const dy = ty - fy;
  const l = Math.hypot(dx, dy) || 1;
  const ux = dx / l;
  const uy = dy / l;
  const bx = tx - ux * len;
  const by = ty - uy * len;
  return poly(
    [
      [tx, ty],
      [bx - uy * half, by + ux * half],
      [bx + uy * half, by - ux * half],
    ],
    true,
    true,
  );
}

/** Line with an arrowhead at its end. The line stops at the arrow base so the tip stays sharp. */
export function arrow(fx: number, fy: number, tx: number, ty: number, len = 5, half = 2.2): string {
  const l = Math.hypot(tx - fx, ty - fy) || 1;
  const bx = tx - ((tx - fx) / l) * len * 0.8;
  const by = ty - ((ty - fy) / l) * len * 0.8;
  return line(fx, fy, bx, by) + arrowHead(fx, fy, tx, ty, len, half);
}

export function plus(cx: number, cy: number, s = 3): string {
  return line(cx - s, cy, cx + s, cy) + line(cx, cy - s, cx, cy + s);
}

export function minus(cx: number, cy: number, s = 3): string {
  return line(cx - s, cy, cx + s, cy);
}
