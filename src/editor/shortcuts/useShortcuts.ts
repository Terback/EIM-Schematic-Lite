import { useEffect } from 'react';
import { useEditor } from '../../store/editorStore';
import * as A from '../actions';
import * as IA from '../images/imageActions';
import { POWER_CATEGORY } from '../../library/builtin/symbols';
import { newProject, openProject, saveProject } from '../../persistence/projectFiles';
import { readOnly } from '../../share/embed';
import { toggleNetHighlight } from '../../sim/ui/netUi';
import { playbackLocked } from '../../sim/playback/lock';
import { stop as stopPlayback, togglePlay } from '../../sim/playback/playback';

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/**
 * Global KiCad-style shortcuts. Single-key commands act on the selection, or on the object
 * under the cursor if nothing is selected. Ignored while typing or while a dialog is open.
 */
export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useEditor.getState();
      if (isTyping(e.target) || s.dialog) return;
      const key = e.key.toLowerCase();
      const ctrl = e.ctrlKey || e.metaKey;
      // V2 read-only embed: only view keys (fit, zoom); nothing edits the drawing.
      if (readOnly()) {
        if (ctrl || e.altKey) return;
        // Simulation Playback: Space plays / pauses, Esc stops (and restores editing).
        if (playbackLocked() && (key === ' ' || key === 'escape')) {
          e.preventDefault();
          if (key === ' ') togglePlay();
          else stopPlayback();
          return;
        }
        if (key === 'home') {
          e.preventDefault();
          A.fitAll();
        } else if (key === '+' || key === '=' || key === '-') {
          e.preventDefault();
          A.zoomBy(key === '-' ? 0.8 : 1.25);
        }
        return;
      }
      // Choosing an export region: only confirm / cancel / view keys; nothing edits the drawing.
      if (s.tool.kind === 'region') {
        if (ctrl || e.altKey) return;
        if (key === 'enter') {
          e.preventDefault();
          A.confirmRegion();
        } else if (key === 'escape') {
          e.preventDefault();
          A.cancelRegion();
        } else if (key === 'home') {
          e.preventDefault();
          A.fitAll();
        } else if (key === '+' || key === '=' || key === '-') {
          e.preventDefault();
          A.zoomBy(key === '-' ? 0.8 : 1.25);
        }
        return;
      }
      // Cropping an image: Enter applies, Escape cancels; nothing else edits the drawing.
      if (s.tool.kind === 'crop') {
        if (ctrl || e.altKey) return;
        if (key === 'enter') {
          e.preventDefault();
          IA.applyCrop();
        } else if (key === 'escape') {
          e.preventDefault();
          IA.cancelCrop();
        }
        return;
      }
      // Lead editing (v0.9.4): B or Escape leaves it; while a tip is dragged only Escape applies.
      // Any other command first leaves lead editing, then runs as usual.
      if (s.tool.kind === 'leads') {
        if (s.tool.drag) {
          if (key === 'escape') {
            e.preventDefault();
            A.escape();
          }
          return;
        }
        if (!ctrl && (key === 'b' || key === 'escape')) {
          e.preventDefault();
          A.exitLeadEdit();
          return;
        }
        if (!['home', '+', '=', '-'].includes(key) && !ctrl) A.exitLeadEdit();
      }
      // While a shape is being drawn, resized or rotated with the mouse, only Escape applies.
      if ((s.tool.kind === 'resize' || s.tool.kind === 'rotate' || s.tool.kind === 'tableCol' || (s.tool.kind === 'shape' && s.tool.draft)) && key !== 'escape') return;

      if (ctrl) {
        const handled = (() => {
          switch (key) {
            case 'z':
              if (e.shiftKey) s.redo();
              else s.undo();
              return true;
            case 'y':
              s.redo();
              return true;
            case 's':
              void saveProject(e.shiftKey);
              return true;
            case 'o':
              void openProject();
              return true;
            case 'a':
              A.selectAll();
              return true;
            case 'c':
              A.copy();
              return true;
            case 'v':
              A.paste();
              return true;
            case 'd':
              A.duplicate();
              return true;
            case 'n':
              newProject();
              return true;
            case 'e':
              s.setDialog({ type: 'export' });
              return true;
          }
          return false;
        })();
        if (handled) e.preventDefault();
        return;
      }
      if (e.altKey) return;

      const run = (fn: () => void) => {
        e.preventDefault();
        fn();
      };
      switch (key) {
        case 'escape':
          // V2: Escape also clears a net highlight (session only).
          if (s.netHighlight) s.setNetHighlight(null);
          return run(A.escape);
        case '`':
          // V2 (KiCad "highlight net"): the net under the cursor; again on the same net clears it.
          return run(toggleNetHighlight);
        case 'a':
          return run(() => s.setDialog({ type: 'add' }));
        case 'p':
          return run(() => s.setDialog({ type: 'add', category: POWER_CATEGORY }));
        case 'w':
          return run(A.startWireTool);
        case 'r':
          return run(A.rotate);
        case 'm':
          return run(() => A.startMove(false));
        case 'g':
          return run(() => A.startMove(true));
        case 'e':
          return run(A.editTarget);
        case 'x':
          // On a pin: toggle a No Connect marker; otherwise mirror (see A.xKey).
          return run(A.xKey);
        case 'y':
          return run(() => A.mirror('y'));
        case 'j':
          return run(A.addJunctionAtCursor);
        case 'b':
          // Stretchable leads of one resistor / diode / capacitor / LED / TO-92 (v0.9.4).
          return run(() => A.toggleLeadEdit());
        case 't':
          return run(() => A.openTextDialog('text'));
        case 'l':
          return run(() => A.openTextDialog('label'));
        case 'backspace':
          // Continuous jumper drawing: remove the most recent bend point, never delete objects.
          if (A.wireBackspace()) return run(() => undefined);
          return run(A.deleteTargets);
        case 'delete':
          return run(A.deleteTargets);
        case 'home':
          return run(A.fitAll);
        case '/':
          return run(A.toggleWirePosture);
        case '+':
        case '=':
          return run(() => A.zoomBy(1.25));
        case '-':
          return run(() => A.zoomBy(0.8));
        case 'enter':
          if (s.tool.kind === 'wire') return run(() => A.wireClick(s.cursor, false, true));
          return;
        case '?':
          return run(() => s.setDialog({ type: 'help' }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
