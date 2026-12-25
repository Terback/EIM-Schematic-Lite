import { useEditor } from '../store/editorStore';
import { isEmptyDoc } from '../editor/tools/docOps';
import { parseProject, parseSettings, serializeProject } from './serialize';
import type { Settings } from '../types';
import { storageKey } from './storageKeys';

const AUTOSAVE_KEY = storageKey('autosave');
const PREFS_KEY = storageKey('prefs');

interface Prefs {
  sidebarOpen: boolean;
  recent: string[];
  /** Grid & theme preferences (also saved in each project). */
  settings?: Settings;
  /** Active colour for new wires (#rrggbb). */
  wireColor?: string;
  /** v0.9.4: last jumper routing style, creation mode and angle snap (new jumper wires only). */
  jumperRoute?: string;
  jumperMode?: string;
  /** V2.1.10: 'auto' | 'none' (connector ends of new jumper wires). */
  jumperEnds?: string;
  angleSnap?: boolean;
  /** v0.9.4: 'auto' | 'schematic' | 'jumper'. */
  wireType?: string;
}

/**
 * V2: while this returns true nothing is written to browser storage (a shared copy is opened
 * without replacing the recipient's own autosaved work; embeds never write).
 */
let autosaveGuard: () => boolean = () => false;
export function setAutosaveGuard(g: () => boolean) {
  autosaveGuard = g;
}

/**
 * Restore UI preferences and the last autosaved document. Returns true if work was recovered.
 * `document: false` restores only the preferences (a shared link is being opened instead).
 */
export function restoreSession(opts: { document?: boolean } = {}): boolean {
  const s = useEditor.getState();
  try {
    const prefs = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<Prefs> | null;
    if (prefs) {
      useEditor.setState({
        sidebarOpen: prefs.sidebarOpen ?? true,
        recent: Array.isArray(prefs.recent) ? prefs.recent.filter((r) => typeof r === 'string').slice(0, 8) : [],
      });
      if (prefs.settings) s.setSettings(parseSettings(prefs.settings));
      if (typeof prefs.wireColor === 'string' && /^#[0-9a-f]{6}$/i.test(prefs.wireColor)) s.setWireColor(prefs.wireColor.toLowerCase());
      if (prefs.jumperRoute === 'orthogonal' || prefs.jumperRoute === 'angled' || prefs.jumperRoute === 'curve') s.setJumperRoute(prefs.jumperRoute);
      if (prefs.jumperMode === 'quick' || prefs.jumperMode === 'continuous') s.setJumperMode(prefs.jumperMode);
      if (prefs.jumperEnds === 'auto' || prefs.jumperEnds === 'none') s.setJumperEnds(prefs.jumperEnds);
      if (typeof prefs.angleSnap === 'boolean') s.setAngleSnap(prefs.angleSnap);
      if (prefs.wireType === 'auto' || prefs.wireType === 'schematic' || prefs.wireType === 'jumper') s.setWireType(prefs.wireType);
    }
  } catch {
    /* ignore corrupt prefs */
  }
  if (opts.document === false) return false;
  try {
    const raw = localStorage.getItem(AUTOSAVE_KEY);
    if (!raw) return false;
    const meta = JSON.parse(raw) as { project: string; fileName: string | null; dirty: boolean };
    const p = parseProject(meta.project);
    s.loadDocument(p.doc, { fileName: meta.fileName, dirty: meta.dirty });
    s.setSettings(p.settings);
    useEditor.setState({ refImage: p.refImage, dirty: meta.dirty });
    return !isEmptyDoc(p.doc);
  } catch {
    return false;
  }
}

/** Debounced autosave of the document and preferences to localStorage. */
export function startAutosave(): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let warned = false;
  const save = () => {
    if (autosaveGuard()) return;
    const s = useEditor.getState();
    // Never persist a half-finished drag or crop (the crop tool shows the whole picture transiently).
    if (s.tool.kind === 'move' || s.tool.kind === 'crop') return;
    const write = (includeImage: boolean) =>
      localStorage.setItem(
        AUTOSAVE_KEY,
        JSON.stringify({ project: serializeProject(s.doc, s.settings, s.refImage, includeImage), fileName: s.fileName, dirty: s.dirty }),
      );
    try {
      write(true);
    } catch {
      // Quota exceeded (large reference image): retry without it.
      try {
        write(false);
      } catch {
        // Too large for browser storage (e.g. many inserted images): say so once; Save still works.
        if (!warned) {
          warned = true;
          s.showToast('Autosave failed: the drawing is too large for browser storage. Use Save to keep it as a file.');
        }
      }
    }
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({
          sidebarOpen: s.sidebarOpen,
          recent: s.recent,
          settings: s.settings,
          wireColor: s.wireColor,
          jumperRoute: s.jumperRoute,
          jumperMode: s.jumperMode,
          jumperEnds: s.jumperEnds,
          angleSnap: s.angleSnap,
          wireType: s.wireType,
        } satisfies Prefs),
      );
    } catch {
      /* ignore */
    }
  };
  const unsub = useEditor.subscribe((s, prev) => {
    if (
      s.doc === prev.doc &&
      s.settings === prev.settings &&
      s.refImage === prev.refImage &&
      s.dirty === prev.dirty &&
      s.sidebarOpen === prev.sidebarOpen &&
      s.recent === prev.recent &&
      s.wireColor === prev.wireColor &&
      s.jumperRoute === prev.jumperRoute &&
      s.jumperMode === prev.jumperMode &&
      s.jumperEnds === prev.jumperEnds &&
      s.angleSnap === prev.angleSnap &&
      s.wireType === prev.wireType &&
      s.tool === prev.tool
    )
      return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(save, 500);
  });
  const onUnload = (e: BeforeUnloadEvent) => {
    save();
    if (useEditor.getState().dirty) {
      e.preventDefault();
      e.returnValue = '';
    }
  };
  window.addEventListener('beforeunload', onUnload);
  return () => {
    unsub();
    window.removeEventListener('beforeunload', onUnload);
  };
}
