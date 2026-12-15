import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/index.css';
import { useEditor } from './store/editorStore';
import { restoreSession, startAutosave } from './persistence/autosave';
import { initCustomLibrary } from './library/custom/storage';
import { initOfficialLibrary } from './library/official';
import { fitAll } from './editor/actions';
import { installCanvasMeasurer } from './editor/text/textLayout';

// Text boxes wrap with real font metrics (the canvas and every export share them).
installCanvasMeasurer();

async function boot() {
  // Custom symbols must be available before a recovered document is rendered. The Standard
  // Library loads in parallel and never blocks start-up (documents embed the symbols they use).
  const official = initOfficialLibrary().catch(() => undefined);
  await initCustomLibrary().catch(() => undefined);
  const recovered = restoreSession();
  startAutosave();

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
  void official.then(() => {
    const w = useEditor.getState().libraryWarnings;
    if (w.length) useEditor.getState().showToast(`Standard Library: ${w.length} problem${w.length === 1 ? '' : 's'} loading symbols (see library panel)`);
  });
}

void boot();

// Expose the store for debugging and automated tests.
(window as unknown as { __schematic: typeof useEditor }).__schematic = useEditor;
