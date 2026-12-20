import { useEffect, useMemo, useRef } from 'react';
import { useEditor } from '../../store/editorStore';
import { renderComponent, renderReferenceImage, renderScene, symbolDef } from '../renderer/scene';
import { HOVER_COLOR, SELECTION_COLOR, THEMES } from '../renderer/themes';
import { useCanvasInteractions } from '../interactions/useCanvasInteractions';
import {
  componentBodyRect,
  componentLabels,
  inflate,
  pinWorldPositions,
  textItemLayout,
} from '../geometry/bounds';
import type { ComponentInstance, Point, Rect, SchematicDoc, Shape, SymbolDef } from '../../types';
import { bendHandles, drawRoute, graphicDraft, leadDropPoint, leadHandles, shapeDraft, wirePreview } from '../actions';
import { isFlexible, jumperShape, wireCenterline, wirePoints } from '../geometry/jumperPath';
import { colHandles } from '../table/tableActions';
import { boxCorners, hasRotateHandle, isLine, lineEnds, rotateHandlePos, ROTATE_HANDLE_PX, shapeHandles } from '../geometry/shapes';
import { renderShape, textBoxGeometry } from '../renderer/shapeRender';
import { layoutTextBox } from '../text/textLayout';
import { allAnchors } from '../geometry/hitTest';
import { samePoint } from '../geometry/snap';
import { danglingEnds, onAnyWire } from '../geometry/junctions';
import { boardPinTitle } from '../../library/eim/boards';
import { NC_HALF, placedNoConnects } from '../tools/noConnect';
import { regionHandles } from '../tools/region';
import { cropCorners, cropHandles, imageShape } from '../images/imageActions';
import { pngObjectUrl, releaseImageUrls } from '../images/imageUrls';
import { holeUnder, mountPinPositions, seatedOn } from '../tools/breadboard';
import { isMountable } from '../../library/breadboard';
import { NetOverlay } from '../../sim/ui/NetOverlay';
import { CompareOverlay } from '../../sim/ui/CompareOverlay';
import { SimOverlay } from '../../sim/ui/SimOverlay';
import { useSim } from '../../sim/ui/simStore';
import { simBody, simLive } from '../../sim/ui/simArtwork';

/** Smart alignment guide colour (editor overlay only). */
const GUIDE_COLOR = '#c026d3';

function Grid() {
  const view = useEditor((s) => s.view);
  const settings = useEditor((s) => s.settings);
  if (!settings.gridVisible) return null;
  let step = settings.gridSize * view.zoom;
  // Too dense to see: show every 2nd / 5th line instead (display only; snapping is unaffected).
  while (step < 8) step *= step * 2 < 8 ? 5 : 2;
  const ox = ((view.offsetX % step) + step) % step;
  const oy = ((view.offsetY % step) + step) % step;
  const r = Math.min(1.2, Math.max(0.7, step / 14));
  const lines = settings.gridStyle === 'lines';
  return (
    <>
      <defs>
        <pattern
          id="grid-pattern"
          width={step}
          height={step}
          patternUnits="userSpaceOnUse"
          patternTransform={`translate(${ox} ${oy})`}
        >
          {lines ? (
            <path d={`M ${step} 0 L 0 0 0 ${step}`} fill="none" stroke="#d5dbe3" strokeWidth={1} />
          ) : (
            <>
              <circle cx={0} cy={0} r={r} fill="#b8c0cc" />
              <circle cx={step} cy={0} r={r} fill="#b8c0cc" />
              <circle cx={0} cy={step} r={r} fill="#b8c0cc" />
              <circle cx={step} cy={step} r={r} fill="#b8c0cc" />
            </>
          )}
        </pattern>
      </defs>
      <rect
        width="100%"
        height="100%"
        fill="url(#grid-pattern)"
        opacity={settings.gridOpacity ?? 1}
        pointerEvents="none"
        data-testid="grid"
      />
    </>
  );
}

/** Outline of an annotation shape (rotated box or the line itself) for hover / selection. */
function shapeOutline(s: Shape, z: number, color: string, dashed: boolean, key: string) {
  if (isLine(s)) {
    const [a, b] = lineEnds(s);
    return <line key={key} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeOpacity={dashed ? 0.35 : 0.3} strokeWidth={Math.max(6 / z, s.strokeWidth + 4 / z)} strokeLinecap="round" />;
  }
  const pts = boxCorners(s).map((p) => `${p.x},${p.y}`).join(' ');
  return (
    <polygon
      key={key}
      points={pts}
      fill="none"
      stroke={color}
      strokeWidth={1 / z}
      strokeDasharray={dashed ? `${4 / z} ${3 / z}` : undefined}
    />
  );
}

function rectEl(r: Rect, zoom: number, color: string, dashed = false, fill = 'none') {
  return (
    <rect
      x={r.x}
      y={r.y}
      width={r.w}
      height={r.h}
      fill={fill}
      stroke={color}
      strokeWidth={1 / zoom}
      strokeDasharray={dashed ? `${4 / zoom} ${3 / zoom}` : undefined}
      rx={2 / zoom}
    />
  );
}

/** Editor-only decorations: hover / selection boxes, pin anchors, previews. Never exported. */
function Overlay({ box }: { box: ReturnType<typeof useCanvasInteractions>['box'] }) {
  const doc = useEditor((s) => s.doc);
  const view = useEditor((s) => s.view);
  const selection = useEditor((s) => s.selection);
  const hover = useEditor((s) => s.hover);
  const tool = useEditor((s) => s.tool);
  const cursor = useEditor((s) => s.cursor);
  const guides = useEditor((s) => s.guides);
  const theme = THEMES[useEditor((s) => s.settings.theme)];
  const wireColor = useEditor((s) => s.wireColor);
  const jumperWires = useEditor((s) => s.jumperWires);
  const continuous = useEditor((s) => s.jumperWires && s.jumperMode === 'continuous');
  // Subscribed so the preview re-renders when the routing changes.
  useEditor((s) => s.jumperRoute);
  const getSym = useEditor((s) => s.getSym);
  const placeSym = useEditor((s) => s.placeSym);
  const viewport = useEditor((s) => s.viewport);
  const z = view.zoom;
  const dangling = useMemo(() => danglingEnds(doc, getSym), [doc, getSym]);

  const sel = new Set(selection);
  const out: React.ReactNode[] = [];

  const compRect = (c: ComponentInstance) => inflate(componentBodyRect(c, getSym(c.symbolId)), 3);

  // Hover highlight (KiCad-style "what will a shortcut act on").
  if (hover && hover.type !== 'refimage' && !sel.has(hover.id) && tool.kind !== 'move') {
    const c = doc.components.find((x) => x.id === hover.id);
    if (c && hover.type === 'component') {
      out.push(<g key="hv">{rectEl(compRect(c), z, HOVER_COLOR, true, 'rgba(14,165,233,0.05)')}</g>);
      const hsym = getSym(c.symbolId);
      // A breadboard has hundreds of holes: only the hole under the cursor is marked (below).
      for (const [i, p] of (hsym.physical?.kind === 'breadboard' ? [] : pinWorldPositions(c, hsym)).entries()) {
        out.push(<circle key={`hp${i}`} cx={p.x} cy={p.y} r={2.5 / z + 0.8} fill="none" stroke={HOVER_COLOR} strokeWidth={1 / z} />);
      }
    }
    if (c && hover.type === 'label') {
      const l = componentLabels(c, getSym(c.symbolId)).find((x) => x.kind === hover.which);
      if (l) out.push(<g key="hl">{rectEl(inflate(l.rect, 1.5), z, HOVER_COLOR, true)}</g>);
    }
    const w = doc.wires.find((x) => x.id === hover.id);
    if (w) {
      out.push(
        <polyline
          key="hw"
          points={wireCenterline(w).map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke={HOVER_COLOR}
          strokeOpacity={0.35}
          strokeWidth={6 / z}
          strokeLinecap="round"
          strokeLinejoin="round"
        />,
      );
    }
    const t = doc.texts.find((x) => x.id === hover.id);
    if (t) out.push(<g key="ht">{rectEl(inflate(textItemLayout(t).rect, 2), z, HOVER_COLOR, true)}</g>);
    const j = doc.junctions.find((x) => x.id === hover.id);
    if (j) out.push(<circle key="hj" cx={j.x} cy={j.y} r={6} fill="none" stroke={HOVER_COLOR} strokeWidth={1 / z} />);
    const sh = (doc.shapes ?? []).find((x) => x.id === hover.id);
    if (sh) out.push(shapeOutline(sh, z, HOVER_COLOR, true, 'hs'));
    if (hover.type === 'noconnect') {
      const nc = placedNoConnects(doc, getSym).find((x) => x.m.id === hover.id);
      if (nc) out.push(<circle key="hn" cx={nc.p.x} cy={nc.p.y} r={NC_HALF + 3} fill="none" stroke={HOVER_COLOR} strokeWidth={1 / z} />);
    }
  }

  // Selection boxes.
  for (const c of doc.components) {
    if (sel.has(c.id)) out.push(<g key={`s${c.id}`}>{rectEl(compRect(c), z, SELECTION_COLOR, false, 'rgba(37,99,235,0.06)')}</g>);
  }
  for (const w of doc.wires) {
    if (sel.has(w.id)) {
      out.push(
        <polyline
          key={`s${w.id}`}
          points={wireCenterline(w).map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke={SELECTION_COLOR}
          strokeOpacity={0.25}
          strokeWidth={6 / z}
          strokeLinecap="round"
          strokeLinejoin="round"
          data-testid="wire-selection"
        />,
      );
    }
  }
  // Bend handles of the one selected flexible jumper (never exported): bend points (filled) and
  // "add" handles in the middle of each leg (hollow; drag to create a bend point).
  const handles = bendHandles();
  if (handles.length) {
    const bw = doc.wires.find((x) => sel.has(x.id) && isFlexible(x));
    if (bw?.route === 'curve') {
      // Control polygon of a curve, so the bend points' effect is visible.
      out.push(
        <polyline
          key="bend-poly"
          points={wirePoints(bw).map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke={SELECTION_COLOR}
          strokeOpacity={0.45}
          strokeWidth={1 / z}
          strokeDasharray={`${3 / z} ${3 / z}`}
        />,
      );
    }
    for (const h of handles) {
      out.push(
        <circle
          key={`bh${h.insert ? 'i' : 'p'}${h.index}`}
          cx={h.p.x}
          cy={h.p.y}
          r={(h.insert ? 3 : 4) / z}
          fill={h.insert ? '#ffffff' : SELECTION_COLOR}
          fillOpacity={h.insert ? 0.85 : 1}
          stroke={SELECTION_COLOR}
          strokeWidth={1.2 / z}
          data-testid={h.insert ? 'bend-add' : 'bend-handle'}
          data-index={h.index}
        />,
      );
    }
  }
  // Lead editing (v0.9.4, overlay only): a square handle on each lead tip of the part; filled
  // when that lead is stretched. The dragged tip shows a green ring when it sits in a hole.
  for (const h of leadHandles()) {
    const dragging = tool.kind === 'leads' && tool.drag?.pin === h.pin;
    const r = 3.5 / z;
    if (dragging && leadDropPoint(h.p, h.p, true).hole) {
      out.push(<circle key={`lh-ring${h.pin}`} cx={h.p.x} cy={h.p.y} r={7 / z} fill="none" stroke="#16a34a" strokeWidth={1.6 / z} data-testid="lead-hole-target" />);
    }
    out.push(
      <rect
        key={`lh${h.pin}`}
        x={h.p.x - r}
        y={h.p.y - r}
        width={2 * r}
        height={2 * r}
        fill={h.custom || dragging ? SELECTION_COLOR : '#ffffff'}
        stroke={SELECTION_COLOR}
        strokeWidth={1.2 / z}
        data-testid="lead-handle"
        data-pin={h.pin}
      />,
    );
  }
  for (const t of doc.texts) {
    if (sel.has(t.id)) out.push(<g key={`s${t.id}`}>{rectEl(inflate(textItemLayout(t).rect, 2), z, SELECTION_COLOR)}</g>);
  }
  for (const j of doc.junctions) {
    if (sel.has(j.id)) out.push(<circle key={`s${j.id}`} cx={j.x} cy={j.y} r={6} fill="none" stroke={SELECTION_COLOR} strokeWidth={1 / z} />);
  }
  for (const { m, p } of placedNoConnects(doc, getSym)) {
    if (sel.has(m.id)) out.push(<circle key={`s${m.id}`} cx={p.x} cy={p.y} r={NC_HALF + 3} fill="none" stroke={SELECTION_COLOR} strokeWidth={1 / z} />);
  }
  const selShapes = (doc.shapes ?? []).filter((x) => sel.has(x.id));
  for (const sh of selShapes) out.push(shapeOutline(sh, z, SELECTION_COLOR, false, `s${sh.id}`));
  // Resize handles: one selected shape only (keeps multi-selection simple and predictable).
  if (selShapes.length === 1 && selection.length === 1 && tool.kind !== 'move' && tool.kind !== 'crop') {
    const hs = 4 / z;
    for (const [i, { p }] of shapeHandles(selShapes[0]).entries()) {
      out.push(
        <rect
          key={`h${i}`}
          x={p.x - hs}
          y={p.y - hs}
          width={hs * 2}
          height={hs * 2}
          fill="#ffffff"
          stroke={SELECTION_COLOR}
          strokeWidth={1.2 / z}
          data-testid="shape-handle"
        />,
      );
    }
  }
  // v0.9.6 column-width handles of one selected table: a grip on the top edge at each inner
  // column edge (drag left / right); the edge is highlighted while dragging.
  for (const h of colHandles()) {
    const active = tool.kind === 'tableCol' && tool.col === h.col;
    if (active) out.push(<line key={`tc-l${h.col}`} x1={h.a.x} y1={h.a.y} x2={h.b.x} y2={h.b.y} stroke={SELECTION_COLOR} strokeWidth={1.5 / z} strokeDasharray={`${4 / z} ${3 / z}`} />);
    out.push(
      <rect
        key={`tc${h.col}`}
        x={h.p.x - 3 / z}
        y={h.p.y - 5 / z}
        width={6 / z}
        height={10 / z}
        rx={1.5 / z}
        fill={active ? SELECTION_COLOR : '#ffffff'}
        stroke={SELECTION_COLOR}
        strokeWidth={1.2 / z}
        data-testid="table-col-handle"
        data-col={h.col}
      />,
    );
  }
  // v0.9.5 rotation handle of one selected library graphic: a stem from the middle of its top
  // edge (in its own rotated frame) to a round grip; the angle is shown while dragging.
  if (selShapes.length === 1 && selection.length === 1 && hasRotateHandle(selShapes[0]) && tool.kind !== 'move' && tool.kind !== 'crop') {
    const sh = selShapes[0];
    const top = rotateHandlePos(sh, 0);
    const hp = rotateHandlePos(sh, ROTATE_HANDLE_PX / z);
    out.push(<line key="rot-stem" x1={top.x} y1={top.y} x2={hp.x} y2={hp.y} stroke={SELECTION_COLOR} strokeWidth={1.2 / z} />);
    out.push(
      <circle
        key="rot-handle"
        cx={hp.x}
        cy={hp.y}
        r={5 / z}
        fill={tool.kind === 'rotate' ? SELECTION_COLOR : '#ffffff'}
        stroke={SELECTION_COLOR}
        strokeWidth={1.2 / z}
        style={{ cursor: 'grab' }}
        data-testid="rotate-handle"
      />,
    );
    if (tool.kind === 'rotate') {
      out.push(
        <text key="rot-angle" x={hp.x + 9 / z} y={hp.y - 7 / z} fontSize={11 / z} fill={SELECTION_COLOR} data-testid="rotate-angle">
          {`${sh.rotation}°`}
        </text>,
      );
    }
  }

  // Wire tool: preview, anchors and snap target.
  if (tool.kind === 'wire') {
    const anchors = allAnchors(doc, getSym);
    const shown = allAnchors(doc, getSym, new Set(doc.components.filter((c) => getSym(c.symbolId).physical?.kind === 'breadboard').map((c) => c.id)));
    for (const [i, p] of shown.entries()) {
      out.push(<circle key={`a${i}`} cx={p.x} cy={p.y} r={2 / z + 0.5} fill="none" stroke="#94a3b8" strokeWidth={1 / z} />);
    }
    const route = tool.points.length ? [...tool.points, ...wirePreview(cursor).slice(1)] : [];
    const flexRoute = drawRoute();
    if (route.length > 1 && flexRoute !== 'orthogonal') {
      const d = jumperShape({ points: route, route: flexRoute, radius: 6, start: 'none', end: 'none' }).d;
      out.push(
        <path
          key="wp"
          d={d}
          fill="none"
          stroke={wireColor ?? '#2f6fd8'}
          strokeWidth={3.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.75}
          data-testid="wire-preview"
        />,
      );
    } else if (route.length > 1) {
      out.push(
        <polyline
          key="wp"
          points={route.map((p) => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke={wireColor ?? (jumperWires ? '#2f6fd8' : theme.wire)}
          strokeWidth={jumperWires ? 3.5 : 1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.75}
        />,
      );
    }
    // v0.9.4 smart alignment guides: dashed, visual only (green marks stay the connection targets).
    for (const [i, g] of guides.entries()) {
      out.push(
        <g key={`guide${i}`} data-testid="snap-guide" data-axis={g.axis} pointerEvents="none">
          <line x1={g.from.x} y1={g.from.y} x2={g.to.x} y2={g.to.y} stroke={GUIDE_COLOR} strokeWidth={1 / z} strokeDasharray={`${4 / z} ${3 / z}`} />
          <path d={`M${g.from.x - 3 / z},${g.from.y - 3 / z}l${6 / z},${6 / z}m0,${-6 / z}l${-6 / z},${6 / z}`} stroke={GUIDE_COLOR} strokeWidth={1.2 / z} />
        </g>,
      );
    }
    const onAnchor = anchors.some((a) => samePoint(a, cursor));
    if (continuous && tool.points.length) {
      // v0.9.4 continuous jumper drawing: start (filled), placed bends (hollow), and the cursor
      // as a candidate final point (dashed ring) when it is on a pin, hole or wire.
      const r = 3.5 / z + 0.6;
      const [start, ...rest] = tool.points;
      const steps = tool.steps ?? [];
      const bendAt = new Set(steps.slice(1).map((n) => n - 1).concat(steps.length ? [tool.points.length - 1] : []));
      for (const [i, p] of rest.entries()) {
        if (!bendAt.has(i + 1)) continue;
        out.push(<circle key={`jb${i}`} cx={p.x} cy={p.y} r={r} fill="#ffffff" stroke="#2563eb" strokeWidth={1.4 / z} data-testid="jumper-bend-point" />);
      }
      out.push(<circle key="js" cx={start.x} cy={start.y} r={r + 0.5} fill="#16a34a" stroke="#ffffff" strokeWidth={1 / z} data-testid="jumper-start" />);
      if (onAnchor || onAnyWire(doc, cursor)) {
        out.push(
          <circle key="jc" cx={cursor.x} cy={cursor.y} r={6 / z + 2} fill="none" stroke="#16a34a" strokeWidth={1.5 / z} strokeDasharray={`${3 / z} ${2 / z}`} data-testid="jumper-end-candidate" />,
        );
      }
    } else if (onAnchor) out.push(<circle key="snap" cx={cursor.x} cy={cursor.y} r={4} fill="none" stroke="#16a34a" strokeWidth={1.5 / z} />);
    else if (onAnyWire(doc, cursor)) {
      // Will connect to this wire (splitting it if the point is mid-segment).
      const s = 3.5;
      out.push(<rect key="snapw" x={cursor.x - s} y={cursor.y - s} width={s * 2} height={s * 2} fill="none" stroke="#16a34a" strokeWidth={1.5 / z} transform={`rotate(45 ${cursor.x} ${cursor.y})`} />);
    }
  }

  // v0.9.4: a text box whose text needs more height than the box shows a small red marker at
  // its lower edge (editor only; the text itself is never cut off).
  for (const sh of doc.shapes ?? []) {
    if (sh.type !== 'textbox' || !sh.label?.text) continue;
    const t = layoutTextBox(sh.label, textBoxGeometry(sh), theme.font);
    if (!t.overflow) continue;
    const c = { x: sh.x + sh.w / 2, y: sh.y + sh.h / 2 };
    const m = 5 / z;
    out.push(
      <g key={`ovf${sh.id}`} transform={sh.rotation ? `rotate(${sh.rotation} ${c.x} ${c.y})` : undefined} data-testid="textbox-overflow" pointerEvents="none">
        <title>Text does not fit: enlarge the box, use Fit Text to Box or a smaller size</title>
        <rect x={sh.x + sh.w / 2 - m * 1.6} y={sh.y + sh.h - m} width={m * 3.2} height={m * 2} rx={m / 2} fill="#dc2626" />
        <text x={sh.x + sh.w / 2} y={sh.y + sh.h + m * 0.35} fontSize={m * 1.6} fill="#ffffff" textAnchor="middle" fontFamily="Arial, sans-serif">…</text>
      </g>,
    );
  }

  // Unconnected wire ends (e.g. left behind when an IC pin was deleted): small open squares.
  if (tool.kind !== 'move') {
    const s = 2 / z + 1;
    for (const [i, p] of dangling.entries()) {
      out.push(<rect key={`de${i}`} x={p.x - s} y={p.y - s} width={s * 2} height={s * 2} fill="none" stroke="#f59e0b" strokeWidth={1 / z} />);
    }
  }

  // Image crop: the whole picture is shown, the part outside the crop rectangle dimmed
  // (editor-only; the document keeps the crop in image units, so this follows rotation).
  if (tool.kind === 'crop') {
    const im = imageShape(doc, tool.id);
    if (im) {
      const poly = (ps: Point[]) => `M${ps.map((p) => `${p.x} ${p.y}`).join('L')}Z`;
      const full = cropCorners(im, { x: 0, y: 0, w: im.a.w, h: im.a.h });
      const inner = cropCorners(im, tool.crop);
      out.push(<path key="cr-mask" d={poly(full) + poly(inner)} fillRule="evenodd" fill="rgba(15,23,42,0.5)" data-testid="crop-mask" />);
      out.push(<path key="cr-full" d={poly(full)} fill="none" stroke={SELECTION_COLOR} strokeWidth={1 / z} strokeDasharray={`${4 / z} ${3 / z}`} />);
      out.push(<path key="cr-box" d={poly(inner)} fill="none" stroke={SELECTION_COLOR} strokeWidth={1.5 / z} data-testid="crop-box" />);
      const hs = 4.5 / z;
      for (const h of cropHandles()) {
        out.push(
          <rect
            key={`cr-${h.grip.hx}${h.grip.hy}`}
            x={h.p.x - hs}
            y={h.p.y - hs}
            width={hs * 2}
            height={hs * 2}
            fill="#ffffff"
            stroke={SELECTION_COLOR}
            strokeWidth={1.2 / z}
            data-testid="crop-handle"
          />,
        );
      }
    }
  }

  // Selected Region export: dim everything outside the rectangle (editor-only, never exported).
  if (tool.kind === 'region') {
    const vw = viewport.width / z;
    const vh = viewport.height / z;
    const vx = -view.offsetX / z;
    const vy = -view.offsetY / z;
    const r = tool.rect;
    const outer = `M${vx - 10} ${vy - 10}h${vw + 20}v${vh + 20}h${-(vw + 20)}Z`;
    const hole = r ? `M${r.x} ${r.y}v${r.h}h${r.w}v${-r.h}Z` : '';
    out.push(<path key="rg-mask" d={outer + hole} fillRule="evenodd" fill="rgba(15,23,42,0.38)" data-testid="region-mask" />);
    if (r) {
      out.push(
        <rect key="rg-box" x={r.x} y={r.y} width={r.w} height={r.h} fill="none" stroke={SELECTION_COLOR} strokeWidth={1.5 / z} strokeDasharray={`${6 / z} ${4 / z}`} data-testid="region-box" />,
      );
      const hs = 4 / z;
      for (const h of regionHandles(r)) {
        out.push(<rect key={`rg-${h.id}`} x={h.p.x - hs} y={h.p.y - hs} width={hs * 2} height={hs * 2} fill="#ffffff" stroke={SELECTION_COLOR} strokeWidth={1.2 / z} />);
      }
      out.push(
        <text key="rg-size" x={r.x} y={r.y - 6 / z} fontSize={11 / z} fill={SELECTION_COLOR} fontFamily="Arial, sans-serif">
          {`${r.w} × ${r.h}`}
        </text>,
      );
    }
  }

  // Box selection.
  if (box) {
    out.push(
      <g key="box">
        {rectEl(box.rect, z, box.crossing ? '#16a34a' : SELECTION_COLOR, box.crossing, box.crossing ? 'rgba(22,163,74,0.06)' : 'rgba(37,99,235,0.06)')}
      </g>,
    );
  }

  // Shape being drawn.
  const draft = shapeDraft();
  if (draft) {
    out.push(<g key="draft" opacity={0.8} dangerouslySetInnerHTML={{ __html: renderShape(draft, theme.font, false) }} />);
    if (!isLine(draft)) out.push(shapeOutline(draft, z, SELECTION_COLOR, true, 'draft-o'));
  }

  // Instrument terminals: name of the terminal under the cursor (editor-only hint).
  if (tool.kind === 'select' || tool.kind === 'wire') {
    const tip = terminalAt(doc, getSym, cursor, 5 / z + 1);
    if (tip) {
      const fs = 11 / z;
      out.push(
        <g key="pin-tip" data-testid="pin-tip">
          <circle cx={tip.p.x} cy={tip.p.y} r={4.5 / z + 1} fill="none" stroke={HOVER_COLOR} strokeWidth={1.5 / z} />
          <text
            x={tip.p.x + 8 / z}
            y={tip.p.y - 8 / z}
            fontSize={fs}
            fontFamily={theme.font}
            fill="#0f172a"
            stroke="#ffffff"
            strokeWidth={3 / z}
            paintOrder="stroke"
          >
            {tip.name}
          </text>
        </g>,
      );
    }
  }

  // Breadboard: the hole under the cursor (subtle ring + its name), only while it is relevant.
  if (tool.kind === 'select' || tool.kind === 'wire') {
    const h = holeUnder(doc, cursor, getSym, 3.5);
    if (h && !terminalAt(doc, getSym, cursor, 5 / z + 1)) {
      out.push(
        <g key="hole-tip" data-testid="hole-tip">
          <rect x={h.at.x - 3.6} y={h.at.y - 3.6} width={7.2} height={7.2} rx={1.2} fill="none" stroke="#16a34a" strokeWidth={1.4 / z} />
          {tool.kind === 'select' || z > 1.2 ? (
            <text x={h.at.x + 7 / z} y={h.at.y - 7 / z} fontSize={10 / z} fontFamily={theme.font} fill="#14532d" stroke="#ffffff" strokeWidth={3 / z} paintOrder="stroke">
              {h.name}
            </text>
          ) : null}
        </g>,
      );
    }
  }

  // v0.9.4 Smart Guides while moving / resizing: dashed alignment lines; equal spacing / size
  // marks in magenta with end ticks. Overlay only: never saved or exported.
  if (tool.kind === 'move' || tool.kind === 'resize' || tool.kind === 'place') {
    for (const [i, g] of guides.entries()) {
      if (!g.kind) {
        out.push(
          <line key={`og${i}`} x1={g.from.x} y1={g.from.y} x2={g.to.x} y2={g.to.y} stroke={GUIDE_COLOR} strokeWidth={1 / z} strokeDasharray={`${4 / z} ${3 / z}`} data-testid="object-guide" data-kind="align" />,
        );
        continue;
      }
      const vert = Math.abs(g.to.x - g.from.x) < Math.abs(g.to.y - g.from.y);
      const t = 4 / z;
      const tick = (p: Point) => (vert ? `M${p.x - t},${p.y}h${2 * t}` : `M${p.x},${p.y - t}v${2 * t}`);
      out.push(
        <path
          key={`og${i}`}
          d={`M${g.from.x},${g.from.y}L${g.to.x},${g.to.y}${tick(g.from)}${tick(g.to)}`}
          stroke="#db2777"
          strokeWidth={1.2 / z}
          fill="none"
          data-testid="object-guide"
          data-kind={g.kind}
        />,
      );
    }
  }

  // Breadboard seat preview: the holes a moved / placed part's pins will sit in.
  if (tool.kind === 'move' || tool.kind === 'place') {
    const parts: ComponentInstance[] = [];
    if (tool.kind === 'move') {
      const ids = new Set(tool.ids);
      const boardMoving = doc.components.some((c) => ids.has(c.id) && getSym(c.symbolId).physical?.kind === 'breadboard');
      if (!boardMoving) for (const c of doc.components) if (ids.has(c.id) && isMountable(getSym(c.symbolId))) parts.push(c);
    } else if (isMountable(placeSym(tool.symbolId))) {
      parts.push({ id: '__ghost__', symbolId: tool.symbolId, name: '', ref: '', value: '', x: cursor.x, y: cursor.y, rotation: tool.rotation, mirror: tool.mirror, showRef: false, showValue: false });
    }
    // The placement ghost is the library version of the symbol (what will be placed).
    const symOf: typeof getSym = tool.kind === 'place' ? (id) => (id === tool.symbolId ? placeSym(id) : getSym(id)) : getSym;
    for (const c of parts.slice(0, 20)) {
      const others = tool.kind === 'move' ? { ...doc, components: doc.components.filter((k) => !tool.ids.includes(k.id) || k.id === c.id) } : doc;
      if (!seatedOn(others, c, c.id === '__ghost__' ? symOf : getSym)) continue;
      for (const [i, p] of mountPinPositions(c, symOf(c.symbolId)).entries()) {
        out.push(<rect key={`seat-${c.id}-${i}`} x={p.x - 3.4} y={p.y - 3.4} width={6.8} height={6.8} rx={1.2} fill="rgba(22,163,74,0.18)" stroke="#16a34a" strokeWidth={1 / z} data-testid="seat-preview" />);
      }
    }
  }

  // Library graphic about to be placed (ghost; the next step number is shown, not consumed).
  if (tool.kind === 'graphic') {
    const g = graphicDraft(cursor);
    if (g) out.push(<g key="graphic-ghost" opacity={0.6} data-testid="graphic-ghost" dangerouslySetInnerHTML={{ __html: renderShape(g, theme.font, false) }} />);
  }

  // Crosshair cursor marker for precise tools.
  if (tool.kind === 'graphic' || tool.kind === 'wire' || tool.kind === 'place' || tool.kind === 'move' || tool.kind === 'text' || tool.kind === 'shape') {
    const s = 6 / z;
    out.push(
      <g key="cross" stroke="#64748b" strokeWidth={1 / z} opacity={0.8}>
        <line x1={cursor.x - s} y1={cursor.y} x2={cursor.x + s} y2={cursor.y} />
        <line x1={cursor.x} y1={cursor.y - s} x2={cursor.x} y2={cursor.y + s} />
      </g>,
    );
  }

  return <g pointerEvents="none">{out}</g>;
}

/** A named terminal of an instrument (EIM Library products) within `tol` of `p`. */
function terminalAt(doc: SchematicDoc, getSym: (id: string) => SymbolDef, p: Point, tol: number): { p: Point; name: string } | null {
  for (const c of doc.components) {
    const sym = getSym(c.symbolId);
    if (!sym.instrument) continue;
    const pins = pinWorldPositions(c, sym);
    for (const [i, q] of pins.entries()) {
      const pd = sym.pins[i];
      // Boards: "Pin 2 · I2C SCL (also GPIO-capable)"; instruments: the terminal name.
      const name = pd?.number ? boardPinTitle(pd) : pd?.name;
      if (name && Math.abs(q.x - p.x) <= tol && Math.abs(q.y - p.y) <= tol) return { p: q, name };
    }
  }
  return null;
}

/** Cursor-following ghost of the component being placed. */
function PlacementGhost() {
  const tool = useEditor((s) => s.tool);
  const cursor = useEditor((s) => s.cursor);
  const doc = useEditor((s) => s.doc);
  const themeId = useEditor((s) => s.settings.theme);
  const placeSym = useEditor((s) => s.placeSym);
  const html = useMemo(() => {
    if (tool.kind !== 'place') return '';
    // Own def id so the ghost never shares element ids with the placed symbols' defs.
    const sym = { ...placeSym(tool.symbolId), id: `ghost__${tool.symbolId}` };
    const ref = `${sym.refPrefix}?`;
    const c: ComponentInstance = {
      id: 'ghost',
      symbolId: sym.id,
      name: sym.name,
      ref,
      value: sym.defaultValue,
      x: cursor.x,
      y: cursor.y,
      rotation: tool.rotation,
      mirror: tool.mirror,
      showRef: !sym.hideRef && !sym.isPower,
      showValue: !sym.hideValue,
    };
    return `<defs>${symbolDef(sym)}</defs>` + renderComponent(c, sym, { theme: THEMES[themeId], getSym: () => sym }, false);
  }, [tool, cursor, themeId, placeSym, doc.symbols]);
  if (!html) return null;
  return <g opacity={0.55} pointerEvents="none" dangerouslySetInnerHTML={{ __html: html }} />;
}

export function SchematicCanvas() {
  const svgRef = useRef<SVGSVGElement>(null);
  const doc = useEditor((s) => s.doc);
  const view = useEditor((s) => s.view);
  const selection = useEditor((s) => s.selection);
  const themeId = useEditor((s) => s.settings.theme);
  const getSym = useEditor((s) => s.getSym);
  const customLibrary = useEditor((s) => s.customLibrary);
  const tool = useEditor((s) => s.tool);
  const refImage = useEditor((s) => s.refImage);
  const setViewport = useEditor((s) => s.setViewport);
  const theme = THEMES[themeId];
  const ix = useCanvasInteractions(svgRef);

  // V2: while simulating, interactive parts show their state (editor only, never exported).
  const simRunning = useSim((s) => s.running);
  const pressed = useSim((s) => s.pressed);
  const simResult = useSim((s) => s.result);
  const simTran = useSim((s) => s.tran);
  const simOff = useSim((s) => s.off);
  const sceneHtml = useMemo(
    () =>
      renderScene(doc, {
        theme,
        getSym,
        highlight: new Set(selection),
        highlightColor: SELECTION_COLOR,
        editor: true,
        imageHref: pngObjectUrl,
        ...(simRunning
          ? {
              simBody: (c: ComponentInstance, sym: SymbolDef) => simBody(c, sym, pressed),
              simLive: (c: ComponentInstance, sym: SymbolDef) => simLive(c, sym, simResult, simTran, simOff, simResult?.playT),
            }
          : {}),
      }),
    // customLibrary is included so symbols re-resolve after the library loads.
    [doc, theme, selection, getSym, customLibrary, simRunning, pressed, simResult, simTran, simOff],
  );

  // Object URLs of images that left the document (after the scene above stopped using them).
  useEffect(() => releaseImageUrls(doc.images), [doc.images]);

  const refHtml = useMemo(() => (refImage?.visible ? renderReferenceImage(refImage) : ''), [refImage]);

  // Track viewport size.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const r = el.getBoundingClientRect();
      setViewport(r.width, r.height);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [setViewport]);

  // Non-passive wheel listener so we can prevent page scroll.
  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    el.addEventListener('wheel', ix.onWheel, { passive: false });
    return () => el.removeEventListener('wheel', ix.onWheel);
  }, [ix.onWheel]);

  const cursorStyle =
    tool.kind === 'select' || tool.kind === 'leads' ? 'default' : tool.kind === 'move' || tool.kind === 'resize' || tool.kind === 'bend' || tool.kind === 'crop' ? 'move' : tool.kind === 'rotate' ? 'grabbing' : tool.kind === 'tableCol' ? 'col-resize' : 'crosshair';

  return (
    <svg
      ref={svgRef}
      className="block h-full w-full select-none outline-none"
      style={{ background: theme.background, cursor: cursorStyle, touchAction: 'none' }}
      onPointerDown={ix.onPointerDown}
      onPointerMove={ix.onPointerMove}
      onPointerUp={ix.onPointerUp}
      onPointerLeave={ix.onPointerLeave}
      onDoubleClick={ix.onDoubleClick}
      onMouseDown={(e) => e.button === 1 && e.preventDefault()}
      onContextMenu={(e) => e.preventDefault()}
      onAuxClick={(e) => e.preventDefault()}
      data-testid="canvas"
    >
      <Grid />
      <g transform={`translate(${view.offsetX} ${view.offsetY}) scale(${view.zoom})`}>
        {refHtml && <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: refHtml }} />}
        <g pointerEvents="none" dangerouslySetInnerHTML={{ __html: sceneHtml }} />
        <PlacementGhost />
        <Overlay box={ix.box} />
        <NetOverlay />
        <CompareOverlay />
        <SimOverlay />
      </g>
    </svg>
  );
}
