import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/index.css';
import { useEditor } from './store/editorStore';
import { restoreSession, startAutosave } from './persistence/autosave';
import { initCustomLibrary } from './library/custom/storage';
import { fitAll } from './editor/actions';

async function boot() {
  // Custom symbols must be available before a recovered document is rendered.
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
}

void boot();

// Expose the store for debugging and automated tests.
(window as unknown as { __schematic: typeof useEditor }).__schematic = useEditor;
