import { useEditor } from '../store/editorStore';
import { emptyDoc } from '../editor/tools/docOps';
import type { SchematicDoc } from '../types';
import { FILE_EXTENSION, parseProject, serializeProject } from './serialize';
import { fitAll } from '../editor/actions';
import { mergeIntoLibrary } from '../library/custom/storage';
import { PRODUCT_NAME } from '../brand';

// Minimal typings for the File System Access API (Chromium only; we fall back elsewhere).
interface FsWritable {
  write(data: Blob | string): Promise<void>;
  close(): Promise<void>;
}
interface FsFileHandle {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<FsWritable>;
}
type PickerOpts = { suggestedName?: string; types?: { description: string; accept: Record<string, string[]> }[] };
declare global {
  interface Window {
    showSaveFilePicker?: (o?: PickerOpts) => Promise<FsFileHandle>;
    showOpenFilePicker?: (o?: PickerOpts) => Promise<FsFileHandle[]>;
  }
}

const PICKER_TYPES = [{ description: `${PRODUCT_NAME} project`, accept: { 'application/json': ['.json'] } }];

let fileHandle: FsFileHandle | null = null;

export function confirmDiscard(): boolean {
  const s = useEditor.getState();
  if (!s.dirty) return true;
  return window.confirm('You have unsaved changes. Discard them?');
}

export function newProject() {
  if (!confirmDiscard()) return;
  const s = useEditor.getState();
  fileHandle = null;
  s.loadDocument(emptyDoc(), { fileName: null });
  s.setRefImage(null);
  s.markSaved(null);
  fitAll();
}

/**
 * Replace the drawing with an untitled, unsaved copy (e.g. an experiment template). Like an
 * import: the previous file handle is dropped, so Save never overwrites the project that was open
 * before, and the view is fitted to the new drawing.
 */
export function loadUntitledCopy(doc: SchematicDoc, fileName: string) {
  const s = useEditor.getState();
  fileHandle = null;
  s.loadDocument(doc, { fileName, dirty: true });
  s.setRefImage(null);
  fitAll();
}

/**
 * Replace the drawing with an imported document (e.g. an LTspice schematic). The caller has
 * already asked about unsaved changes. The result is a new, unsaved project: the previous file
 * handle is dropped so Save never overwrites the project that was open before.
 */
export function loadImportedDocument(doc: SchematicDoc, sourceName: string) {
  const s = useEditor.getState();
  fileHandle = null;
  const base = sourceName.replace(/\.[^.]+$/, '') || 'imported';
  s.loadDocument(doc, { fileName: `${base}${FILE_EXTENSION}`, dirty: true });
  s.setRefImage(null);
  fitAll();
  s.showToast(`Imported ${sourceName}`);
}

export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function baseName(): string {
  const n = useEditor.getState().fileName;
  return n ? n.replace(/\.schematic\.json$|\.json$/i, '') : 'schematic';
}

export async function saveProject(saveAs = false): Promise<void> {
  const s = useEditor.getState();
  const json = serializeProject(s.doc, s.settings, s.refImage);
  const suggested = `${baseName()}${FILE_EXTENSION}`;
  try {
    if (window.showSaveFilePicker) {
      if (!fileHandle || saveAs) fileHandle = await window.showSaveFilePicker({ suggestedName: suggested, types: PICKER_TYPES });
      const w = await fileHandle.createWritable();
      await w.write(json);
      await w.close();
      s.markSaved(fileHandle.name);
    } else {
      downloadBlob(new Blob([json], { type: 'application/json' }), suggested);
      s.markSaved(suggested);
    }
    s.showToast('Project saved');
  } catch (e) {
    if ((e as Error).name !== 'AbortError') s.showToast(`Save failed: ${(e as Error).message}`);
  }
}

export async function loadProjectText(text: string, name: string | null) {
  const s = useEditor.getState();
  const p = parseProject(text);
  s.loadDocument(p.doc, { fileName: name });
  s.setSettings(p.settings);
  s.setRefImage(p.refImage);
  s.markSaved(name);
  // Custom symbols travel with the project: add any missing ones to the local library.
  await mergeIntoLibrary(Object.values(p.doc.symbols));
  fitAll();
  s.showToast(`Opened ${name ?? 'project'}`);
}

export async function openProject(): Promise<void> {
  if (!confirmDiscard()) return;
  const s = useEditor.getState();
  try {
    if (window.showOpenFilePicker) {
      const [h] = await window.showOpenFilePicker({ types: PICKER_TYPES });
      const f = await h.getFile();
      await loadProjectText(await f.text(), f.name);
      fileHandle = h;
      return;
    }
    const f = await pickFile('.json,application/json');
    if (!f) return;
    fileHandle = null;
    await loadProjectText(await f.text(), f.name);
  } catch (e) {
    if ((e as Error).name !== 'AbortError') s.showToast(`Could not open file: ${(e as Error).message}`);
  }
}

/** Open a native file chooser and resolve with the chosen file (or null). */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}
