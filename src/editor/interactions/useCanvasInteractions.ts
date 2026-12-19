import { useCallback, useRef, useState } from 'react';
import type { Point, Rect, ReferenceImage, SchematicDoc } from '../../types';
import { useEditor } from '../../store/editorStore';
import { screenToWorld, zoomAt, panBy } from '../geometry/view';
import { snapPoint } from '../geometry/snap';
import { boxSelect, hitTest, type Hit } from '../geometry/hitTest';
import { componentLabels, rectFromPoints, type LabelKind } from '../geometry/bounds';
import { labelLocalFromWorld, updateComponent } from '../tools/docOps';
import * as A from '../actions';
import * as BA from '../table/tableActions';
import * as IA from '../images/imageActions';
import * as SIM from '../../sim/ui/simStore';
import { controlsEnabled, readOnly } from '../../share/embed';

/** Pick tolerance in screen pixels. */
const PICK_PX = 5;
/** Mouse travel (screen px) before a press becomes a drag. */
const DRAG_PX = 4;
/** Half-size of a shape resize handle's pick area (screen px). */
const HANDLE_PX = 6;

type Drag =
  | null
  | { type: 'pan'; last: Point }
  | { type: 'box'; start: Point; startScreen: Point }
  | { type: 'pending'; hit: Hit; startScreen: Point; startWorld: Point; raw?: Point }
  | { type: 'label'; compId: string; which: LabelKind; startWorld: Point; center: Point; orig: SchematicDoc }
  | { type: 'refimage'; startWorld: Point; orig: ReferenceImage };

export interface BoxState {
  rect: Rect;
  crossing: boolean;
}

const st = () => useEditor.getState();

export function useCanvasInteractions(svgRef: React.RefObject<SVGSVGElement | null>) {
  const drag = useRef<Drag>(null);
  const [box, setBox] = useState<BoxState | null>(null);

  const screenPoint = useCallback(
    (e: { clientX: number; clientY: number }): Point => {
      const r = svgRef.current!.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    },
    [svgRef],
  );

  /** Update the store cursor (snapped) and return raw + snapped world positions. */
  const track = useCallback(
    (sp: Point, alt = false) => {
      const s = st();
      const raw = screenToWorld(s.view, sp);
      let p: Point;
      let anchor = false;
      if (s.tool.kind === 'wire') {
        const w = A.wireSnap(raw, A.drawRoute() === 'orthogonal');
        p = w.p;
        anchor = w.anchor;
        A.wireTrack(raw);
      } else if (s.tool.kind === 'place') {
        p = A.placeSnap(raw, alt);
      } else {
        p = snapPoint(raw, s.settings.gridSize, s.settings.snap);
      }
      s.setCursor(p);
      s.setPointer(raw);
      return { raw, p, anchor };
    },
    [],
  );

  const updateHover = useCallback((raw: Point) => {
    const s = st();
    if (s.tool.kind !== 'select' && s.tool.kind !== 'wire' && s.tool.kind !== 'probe') {
      s.setHover(null);
      return;
    }
    s.setHover(hitTest(s.doc, raw, PICK_PX / s.view.zoom, s.getSym, s.refImage));
  }, []);

  const onPointerDown = useCallback(
    (e: React.PointerEvent) => {
      const s = st();
      const sp = screenPoint(e);
      const { raw, p, anchor } = track(sp, e.altKey);
      (e.target as Element).setPointerCapture?.(e.pointerId);

      if (e.button === 1) {
        e.preventDefault();
        drag.current = { type: 'pan', last: sp };
        return;
      }
      // V2 read-only embed: a left drag pans; while simulating, interactive embeds operate the
      // circuit's controls (simPointerDown / simClick). Nothing is selected, moved or edited.
      if (readOnly()) {
        if (e.button !== 0) return;
        const hit = controlsEnabled() ? hitTest(s.doc, raw, PICK_PX / s.view.zoom, s.getSym, null) : null;
        if (hit && hit.type !== 'refimage' && SIM.useSim.getState().running) {
          SIM.simPointerDown(hit);
          drag.current = { type: 'pending', hit, startScreen: sp, startWorld: p, raw };
        } else drag.current = { type: 'pan', last: sp };
        return;
      }
      if (s.contextMenu) s.setContextMenu(null);
      if (e.button === 2) {
        // Right click: finish/cancel the current operation (KiCad-like); in select mode,
        // shapes get a small menu (stacking order, edit, duplicate, delete).
        if (s.tool.kind === 'move') A.finishMove();
        else if (s.tool.kind === 'select') {
          const hit = hitTest(s.doc, raw, PICK_PX / s.view.zoom, s.getSym, null);
          A.openContextMenu(sp, hit && hit.type !== 'refimage' ? hit.id : null, raw);
        } else A.escape();
        return;
      }
      if (e.button !== 0) return;

      switch (s.tool.kind) {
        case 'place':
          A.placeAt(p);
          return;
        case 'wire':
          A.wireClick(p, anchor, e.detail >= 2);
          return;
        case 'move':
          A.finishMove();
          return;
        case 'text':
          s.setDialog({ type: 'text', at: p, textKind: s.tool.textKind });
          s.setTool({ kind: 'select' });
          return;
        case 'graphic':
          A.placeGraphic(p);
          return;
        case 'shape':
          A.shapeDown(p);
          return;
        case 'resize':
        case 'bend':
          return;
        case 'leads': {
          // Lead editing: a tip handle starts a drag; a click anywhere else leaves the mode and
          // is handled as an ordinary click below.
          const pin = A.leadHandleAt(raw, (HANDLE_PX + 2) / s.view.zoom);
          if (pin) {
            A.startLeadDrag(pin);
            return;
          }
          A.exitLeadEdit();
          break;
        }
        case 'crop':
          // Crop mode: only the crop rectangle is edited (handles / drag inside).
          IA.cropDown(raw, (HANDLE_PX + 2) / s.view.zoom);
          return;
        case 'region':
          // Region mode only edits the export rectangle: nothing in the drawing is picked.
          A.regionDown(raw, HANDLE_PX / s.view.zoom);
          return;
        case 'probe':
          // V2 probe tool: pin / unpin a probe; nothing is selected or moved.
          SIM.probeClick(raw, hitTest(s.doc, raw, PICK_PX / s.view.zoom, s.getSym, null), 8 / s.view.zoom);
          return;
      }

      // Bend handles of the selected angled / curve jumper wire: drag to move (or create) a point.
      const bend = A.bendHandleAt(raw, HANDLE_PX / s.view.zoom);
      if (bend && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        A.startBend(bend.id, bend.index, bend.insert);
        return;
      }

      // v0.9.6: column-width handles of a selected table.
      const col = BA.colHandleAt(raw, (HANDLE_PX + 1) / s.view.zoom);
      if (col && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        BA.startColDrag(col.id, col.col);
        return;
      }

      // v0.9.5: the rotation handle of a selected library graphic (Shift while dragging: 15° steps).
      const rot = A.rotateHandleAt(raw, (HANDLE_PX + 2) / s.view.zoom);
      if (rot && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        A.startRotate(rot);
        return;
      }

      const handle = A.handleAt(raw, HANDLE_PX / s.view.zoom);
      if (handle && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        A.startResize(handle.id, handle.handle);
        return;
      }

      const hit = hitTest(s.doc, raw, PICK_PX / s.view.zoom, s.getSym, s.refImage);
      const additive = e.shiftKey || e.ctrlKey || e.metaKey;
      if (hit && hit.type !== 'refimage') {
        const id = hit.id;
        // V2: while simulating, holding a push button presses it (released on pointer-up).
        SIM.simPointerDown(hit);
        if (additive) {
          s.setSelection(s.selection.includes(id) ? s.selection.filter((x) => x !== id) : [...s.selection, id]);
        } else if (!s.selection.includes(id)) {
          s.setSelection([id]);
        }
        drag.current = { type: 'pending', hit, startScreen: sp, startWorld: p, raw };
        return;
      }
      if (hit?.type === 'refimage' && !additive) {
        s.setSelection([]);
        drag.current = { type: 'pending', hit, startScreen: sp, startWorld: raw };
        return;
      }
      if (!additive) s.setSelection([]);
      drag.current = { type: 'box', start: raw, startScreen: sp };
    },
    [screenPoint, track],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent) => {
      const s = st();
      const sp = screenPoint(e);
      const d = drag.current;
      if (d?.type === 'pan') {
        s.setView(panBy(s.view, sp.x - d.last.x, sp.y - d.last.y));
        d.last = sp;
        return;
      }
      const { raw, p } = track(sp, e.altKey);
      if (readOnly()) return;

      if (s.tool.kind === 'move') {
        // Alt: no smart guides (temporary bypass).
        A.updateMove(p, e.altKey);
        return;
      }
      if (s.tool.kind === 'shape') {
        A.shapeDrag(p, e.shiftKey);
        return;
      }
      if (s.tool.kind === 'resize') {
        A.updateResize(p, e.altKey);
        return;
      }
      if (s.tool.kind === 'rotate') {
        A.updateRotate(raw, e.shiftKey);
        return;
      }
      if (s.tool.kind === 'tableCol') {
        BA.updateColDrag(raw);
        return;
      }
      if (s.tool.kind === 'bend') {
        // Grid-snapped unless Alt is held (free placement).
        A.updateBend(e.altKey ? raw : p);
        return;
      }
      if (s.tool.kind === 'leads' && s.tool.drag) {
        // Snaps to a breadboard hole under the cursor, else the grid (Alt: free).
        A.updateLeadDrag(raw, e.altKey);
        return;
      }
      if (s.tool.kind === 'crop') {
        IA.cropMove(raw);
        return;
      }
      if (s.tool.kind === 'region') {
        A.regionMove(raw);
        return;
      }
      if (s.tool.kind === 'wire') A.wireTrack(p);

      if (d?.type === 'box') {
        const crossing = sp.x < d.startScreen.x;
        setBox({ rect: rectFromPoints(d.start, raw), crossing });
        return;
      }
      if (d?.type === 'pending') {
        if (Math.hypot(sp.x - d.startScreen.x, sp.y - d.startScreen.y) < DRAG_PX) return;
        const hit = d.hit;
        if (hit.type === 'label') {
          const c = s.doc.components.find((x) => x.id === hit.id);
          const l = c && componentLabels(c, s.getSym(c.symbolId)).find((x) => x.kind === hit.which);
          if (!c || !l) return;
          drag.current = {
            type: 'label',
            compId: c.id,
            which: hit.which,
            startWorld: raw,
            center: { x: l.rect.x + l.rect.w / 2, y: l.rect.y + l.rect.h / 2 },
            orig: s.doc,
          };
        } else if (hit.type === 'refimage') {
          if (s.refImage) drag.current = { type: 'refimage', startWorld: d.startWorld, orig: s.refImage };
        } else {
          drag.current = null;
          // Mouse drag behaves like G: wires stay attached.
          A.startMove(true, true, s.selection, d.startWorld);
          A.updateMove(p);
        }
        return;
      }
      if (d?.type === 'label') {
        const c = d.orig.components.find((x) => x.id === d.compId)!;
        const world = { x: d.center.x + raw.x - d.startWorld.x, y: d.center.y + raw.y - d.startWorld.y };
        const local = labelLocalFromWorld(c, world);
        s.setDocTransient(updateComponent(d.orig, c.id, d.which === 'ref' ? { refPos: local } : d.which === 'value' ? { valuePos: local } : { productPos: local }));
        return;
      }
      if (d?.type === 'refimage') {
        s.setRefImage({ ...d.orig, x: d.orig.x + raw.x - d.startWorld.x, y: d.orig.y + raw.y - d.startWorld.y });
        return;
      }
      updateHover(raw);
    },
    [screenPoint, track, updateHover],
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent) => {
      const s = st();
      const d = drag.current;
      drag.current = null;
      SIM.release();
      // V2: while simulating, a click (no drag) on a switch toggles it (one undoable edit).
      if (d?.type === 'pending' && !e.shiftKey && !e.ctrlKey && !e.metaKey) SIM.simClick(d.hit, d.raw);
      if (d?.type === 'box') {
        setBox(null);
        const raw = screenToWorld(s.view, screenPoint(e));
        const rect = rectFromPoints(d.start, raw);
        if (rect.w * s.view.zoom > 2 || rect.h * s.view.zoom > 2) {
          const crossing = screenPoint(e).x < d.startScreen.x;
          const ids = boxSelect(s.doc, rect, crossing, s.getSym);
          const additive = e.shiftKey || e.ctrlKey || e.metaKey;
          s.setSelection(additive ? [...new Set([...s.selection, ...ids])] : ids);
        }
        return;
      }
      if (d?.type === 'label') {
        if (s.doc !== d.orig) s.commit(s.doc, d.orig);
        return;
      }
      if (s.tool.kind === 'move' && s.tool.viaMouse) A.finishMove();
      else if (s.tool.kind === 'shape') A.shapeUp();
      else if (s.tool.kind === 'resize') A.finishResize();
      else if (s.tool.kind === 'rotate') A.finishRotate();
      else if (s.tool.kind === 'tableCol') BA.finishColDrag();
      else if (s.tool.kind === 'bend') A.finishBend();
      else if (s.tool.kind === 'leads') A.finishLeadDrag();
      else if (s.tool.kind === 'crop') IA.cropUp();
      else if (s.tool.kind === 'region') A.regionUp();
    },
    [screenPoint],
  );

  const onDoubleClick = useCallback(
    (e: React.MouseEvent) => {
      const s = st();
      if (readOnly()) return;
      if (s.tool.kind === 'crop') {
        IA.applyCrop();
        return;
      }
      // Continuous jumper drawing: a double-click finishes at its (already placed) point.
      if (s.tool.kind === 'wire' && A.continuousJumper()) {
        if (s.tool.points.length >= 2) A.wireClick(s.cursor, false, true);
        return;
      }
      if (s.tool.kind !== 'select') return;
      const raw = screenToWorld(s.view, screenPoint(e));
      // Double-click a bend point: remove it.
      const bend = A.bendHandleAt(raw, HANDLE_PX / s.view.zoom);
      if (bend && !bend.insert) {
        A.removeBendPoint(bend.id, bend.index);
        return;
      }
      const hit = hitTest(s.doc, raw, PICK_PX / s.view.zoom, s.getSym, null);
      if (!hit || hit.type === 'refimage') return;
      if (hit.type === 'component' || hit.type === 'label') s.setDialog({ type: 'props', id: hit.id });
      else if (hit.type === 'wire') s.setDialog({ type: 'wire-color', ids: [hit.id] });
      else if (hit.type === 'shape') {
        // v0.9.6: double-click a table cell / header to edit it in place.
        const cell = BA.cellUnder(hit.id, raw);
        if (cell) BA.startCellEdit(cell);
        else A.editShapes([hit.id]);
      } else if (hit.type === 'text') {
        const t = s.doc.texts.find((x) => x.id === hit.id);
        if (t) s.setDialog({ type: 'text', id: t.id, textKind: t.kind });
      }
    },
    [screenPoint],
  );

  const onWheel = useCallback(
    (e: WheelEvent) => {
      e.preventDefault();
      const s = st();
      const sp = screenPoint(e);
      // Normalise line/page deltas to pixels.
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      s.setView(zoomAt(s.view, sp, Math.exp(-dy * 0.0015)));
      track(sp);
    },
    [screenPoint, track],
  );

  const onPointerLeave = useCallback(() => {
    if (!drag.current) st().setHover(null);
  }, []);

  return { box, onPointerDown, onPointerMove, onPointerUp, onDoubleClick, onWheel, onPointerLeave };
}
