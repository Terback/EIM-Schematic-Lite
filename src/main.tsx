import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/index.css';
import { useEditor } from './store/editorStore';
import { restoreSession, setAutosaveGuard, startAutosave } from './persistence/autosave';
import { setCommitGuard } from './store/editorStore';
import { embedAllows, parseEmbed, useEmbed } from './share/embed';
import { payloadFromHash } from './share/shareLink';
import { openShared, sharedCopyOpen } from './share/shareSession';
import { initCustomLibrary } from './library/custom/storage';
import { initOfficialLibrary } from './library/official';
import { fitAll } from './editor/actions';
import { installCanvasMeasurer } from './editor/text/textLayout';
import { initUiScale, useUiScale } from './ui/scale';
import { initWorkspace, useWorkspace } from './ui/workspace';
import { useRecorder } from './recorder/session';

// Text boxes wrap with real font metrics (the canvas and every export share them).
installCanvasMeasurer();

async function boot() {
  // Custom symbols must be available before a recovered document is rendered. The Standard
  // Library loads in parallel and never blocks start-up (documents embed the symbols they use).
  const official = initOfficialLibrary().catch(() => undefined);
  // V2: an embed (?embed=1) or a shared link (#share=…). Neither replaces the user's own
  // autosaved work; an embed does not touch browser storage or My Library at all.
  const embed = parseEmbed(window.location.search);
  // V2.0.1: Interface Scale and workspace layout are browser preferences; an embed uses the
  // defaults and never reads or writes browser storage.
  initUiScale(!embed);
  initWorkspace(!embed);
  const payload = payloadFromHash(window.location.hash);
  let recovered = false;
  if (embed) {
    useEmbed.setState({ cfg: embed });
    setCommitGuard(embedAllows);
    setAutosaveGuard(() => true);
    if (!payload) useEmbed.setState({ error: 'This embed has no project in its address.' });
  } else {
    await initCustomLibrary().catch(() => undefined);
    recovered = restoreSession({ document: !payload });
    setAutosaveGuard(sharedCopyOpen);
    startAutosave();
  }

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );

  // Fit once the canvas has measured itself.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      fitAll();
      if (recovered) useEditor.getState().showToast('Recovered your previous session');
    }),
  );
  if (payload) {
    // Wait for the Standard Library: shared projects may use its symbols.
    await official;
    const err = await openShared(payload);
    if (err && !embed) {
      // A broken link never loses the user's work: their session is restored instead.
      const back = restoreSession();
      fitAll();
      useEditor.getState().showToast(back ? `${err} Your previous session was restored.` : err);
    }
  }
  if (!embed) {
    // Another shared link pasted into this tab.
    window.addEventListener('hashchange', () => {
      const p = payloadFromHash(window.location.hash);
      if (!p) return;
      if (useEditor.getState().dirty && !window.confirm('Open the shared project? Unsaved changes to the current drawing will be lost.')) return;
      void openShared(p).then((e) => e && useEditor.getState().showToast(e));
    });
  }
  void official.then(() => {
    const w = useEditor.getState().libraryWarnings;
    if (w.length) useEditor.getState().showToast(`Standard Library: ${w.length} problem${w.length === 1 ? '' : 's'} loading symbols (see library panel)`);
  });
}

void boot();

// Expose the store for debugging and automated tests.
(window as unknown as { __schematic: typeof useEditor }).__schematic = useEditor;
(window as unknown as { __ui: unknown }).__ui = { scale: useUiScale, workspace: useWorkspace };
(window as unknown as { __recorder: unknown }).__recorder = useRecorder;
