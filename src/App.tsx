import { useEffect, useRef, useState } from 'react';
import { useEditor } from './store/editorStore';
import { useArea } from './ui/workspace';
import { Toolbar } from './components/toolbar/Toolbar';
import { Sidebar, DRAG_MIME } from './components/sidebar/Sidebar';
import { StatusBar } from './components/statusbar/StatusBar';
import { SchematicCanvas } from './editor/canvas/SchematicCanvas';
import { useShortcuts } from './editor/shortcuts/useShortcuts';
import { AddComponentDialog } from './components/dialogs/AddComponentDialog';
import { PropertiesDialog } from './components/dialogs/PropertiesDialog';
import { TextDialog } from './components/dialogs/TextDialog';
import { ExportDialog } from './components/dialogs/ExportDialog';
import { ImportSvgDialog } from './components/dialogs/ImportSvgDialog';
import { IcGeneratorDialog } from './components/dialogs/IcGeneratorDialog';
import { RefImageDialog } from './components/dialogs/RefImageDialog';
import { HelpDialog } from './components/dialogs/HelpDialog';
import { WireColorDialog } from './components/dialogs/WireColorDialog';
import { LibraryImportDialog } from './components/dialogs/LibraryImportDialog';
import { LibraryExportDialog } from './components/dialogs/LibraryExportDialog';
import { ShapeDialog } from './components/dialogs/ShapeDialog';
import { EquationDialog } from './components/dialogs/EquationDialog';
import { LtspiceImportDialog } from './components/dialogs/LtspiceImportDialog';
import { ShapeContextMenu } from './components/ShapeContextMenu';
import { RegionBar } from './components/RegionBar';
import { CropBar } from './components/CropBar';
import { ConnectionsPanel } from './sim/ui/ConnectionsPanel';
import { ComparePanel } from './sim/ui/ComparePanel';
import { ExperimentsDialog } from './sim/ui/ExperimentsDialog';
import { SimPanel } from './sim/ui/SimPanel';
import { WaveViewer } from './sim/ui/WaveViewer';
import { ExplanationPanel } from './content/ExplanationPanel';
import { ExamplesDialog } from './content/ExamplesDialog';
import { readOnly, shows, useEmbed } from './share/embed';
import { ShareDialog } from './share/ShareDialog';
import { FitOnRun } from './sim/ui/FitOnRun';
import { EmbedBar, EmbedError, FramedNotice, SharedBar } from './share/EmbedBar';
import { ImageDialog } from './components/dialogs/ImageDialog';
import { BomDialog } from './components/dialogs/BomDialog';
import { TableDialog } from './components/dialogs/TableDialog';
import { BomRefreshDialog } from './components/dialogs/BomRefreshDialog';
import { TableCellEditor } from './components/TableCellEditor';
import { insertImageFile } from './editor/images/imageActions';
import { isImageFile } from './editor/images/loadImage';
import { screenToWorld } from './editor/geometry/view';
import { snapPoint } from './editor/geometry/snap';
import { addComponent, createComponent } from './editor/tools/docOps';
import { initRecorder, RecordCountdown, RecorderDialog, recordingAllowed, RecordingDoneDialog } from './recorder/RecorderUi';

function DialogHost() {
  const d = useEditor((s) => s.dialog);
  if (!d) return null;
  switch (d.type) {
    case 'add':
      return <AddComponentDialog category={d.category} />;
    case 'props':
      return <PropertiesDialog key={d.id} id={d.id} />;
    case 'text':
      return <TextDialog key={d.id ?? 'new'} id={d.id} at={d.at} textKind={d.textKind} />;
    case 'export':
      return <ExportDialog />;
    case 'import-svg':
      return <ImportSvgDialog />;
    case 'ic':
      return <IcGeneratorDialog key={d.componentId ?? 'new'} componentId={d.componentId} />;
    case 'wire-color':
      return <WireColorDialog key={d.ids.join(',')} ids={d.ids} others={d.others} />;
    case 'library-import':
      return <LibraryImportDialog />;
    case 'library-export':
      return <LibraryExportDialog />;
    case 'refimage':
      return <RefImageDialog />;
    case 'shape':
      return <ShapeDialog key={d.ids.join(',')} ids={d.ids} base={d.base} />;
    case 'equation':
      return <EquationDialog key={d.id ?? 'new'} id={d.id} />;
    case 'image':
      return <ImageDialog key={d.id} id={d.id} />;
    case 'bom':
      return <BomDialog scope={d.scope} />;
    case 'table':
      return <TableDialog key={d.id} id={d.id} />;
    case 'bom-refresh':
      return <BomRefreshDialog id={d.id} conflicts={d.conflicts} />;
    case 'import-ltspice':
      return <LtspiceImportDialog key={d.fileName} fileName={d.fileName} bytes={d.bytes} error={d.error} />;
    case 'examples':
      return <ExamplesDialog />;
    case 'share':
      return <ShareDialog />;
    case 'experiments':
      return <ExperimentsDialog />;
    case 'help':
      return <HelpDialog />;
    case 'recorder':
      return <RecorderDialog />;
    case 'recording':
      return <RecordingDoneDialog />;
  }
}

function Toast() {
  const toast = useEditor((s) => s.toast);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!toast) return;
    setVisible(true);
    const t = setTimeout(() => setVisible(false), 2200);
    return () => clearTimeout(t);
  }, [toast]);
  if (!toast || !visible) return null;
  return (
    <div className="ui-zoom pointer-events-none fixed bottom-10 left-1/2 z-50 -translate-x-1/2 rounded-md bg-slate-800 px-3 py-1.5 text-[13px] text-white shadow-lg" role="status">
      {toast.text}
    </div>
  );
}

/** Drop a symbol dragged from the sidebar, or PNG / SVG image files, onto the canvas. */
function onDrop(e: React.DragEvent<HTMLDivElement>) {
  if (readOnly()) return;
  const files = Array.from(e.dataTransfer.files ?? []);
  if (files.length && !e.dataTransfer.getData(DRAG_MIME)) {
    e.preventDefault();
    const s = useEditor.getState();
    if (s.tool.kind !== 'select' || s.dialog) return;
    const r = e.currentTarget.getBoundingClientRect();
    const at = screenToWorld(s.view, { x: e.clientX - r.left, y: e.clientY - r.top });
    const images = files.filter(isImageFile);
    if (!images.length) {
      s.showToast('Only PNG and SVG images can be dropped onto the drawing.');
      return;
    }
    void (async () => {
      for (const [i, f] of images.entries()) await insertImageFile(f, { x: at.x + i * 20, y: at.y + i * 20 });
    })();
    return;
  }
  const id = e.dataTransfer.getData(DRAG_MIME);
  if (!id) return;
  e.preventDefault();
  const s = useEditor.getState();
  const r = e.currentTarget.getBoundingClientRect();
  const p = snapPoint(screenToWorld(s.view, { x: e.clientX - r.left, y: e.clientY - r.top }), s.settings.gridSize, s.settings.snap);
  const sym = s.placeSym(id);
  const c = createComponent(s.doc, sym, p);
  s.commit(addComponent(s.doc, c, sym));
  s.setSelection([c.id]);
  s.pushRecent(id);
}

export default function App() {
  useShortcuts();
  // V2 embed: a compact bar instead of the editor chrome (editor mode keeps the full tools).
  const embed = useEmbed((s) => s.cfg);
  const full = !embed || embed.mode === 'editor';
  // V2.1 Lesson Recorder: settings and a recording left from an earlier visit (own tab only).
  useEffect(() => {
    if (recordingAllowed(embed)) initRecorder();
  }, [embed]);
  // The canvas area, for panel layout over the canvas (visual px).
  const mainRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => useArea.setState({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // V2.0.1 Interface Scale: every interface region is drawn with CSS zoom (`ui-zoom`, --ui);
  // the canvas never is (Canvas Zoom alone sizes the drawing). See src/ui/scale.ts.
  return (
    <div className="flex h-full flex-col">
      <div className="ui-zoom shrink-0">
        <FramedNotice />
      </div>
      {embed && (
        <div className="ui-zoom @container shrink-0">
          <EmbedBar />
        </div>
      )}
      {full && (
        <div className="ui-zoom @container relative z-30 shrink-0">
          <Toolbar />
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        {full && <Sidebar />}
        <main
          ref={mainRef}
          className="relative min-w-0 flex-1"
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes(DRAG_MIME) || e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
            }
          }}
          onDrop={onDrop}
        >
          <SchematicCanvas />
          <TableCellEditor />
          {/* Panels over the canvas, drawn at the Interface Scale (the layer itself lets the
              pointer through to the canvas; its children take it). */}
          <div className="ui-layer">
            <RegionBar />
            <CropBar />
            <ConnectionsPanel />
            <ComparePanel />
            {shows('waves') && <WaveViewer />}
            <SimPanel />
            <SharedBar />
            <EmbedError />
          </div>
          <ShapeContextMenu />
          <FitOnRun />
        </main>
        {shows('explanation') && <ExplanationPanel />}
      </div>
      {full && (
        <div className="ui-zoom shrink-0">
          <StatusBar />
        </div>
      )}
      <DialogHost />
      <RecordCountdown />
      <Toast />
    </div>
  );
}
