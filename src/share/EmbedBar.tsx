// Bars of V2 shared content: the compact bar of an embed (title, Run, Explanation, Reset,
// Fullscreen, Open in EEDraw), the notice of a shared copy in the full application, and
// the notice shown when the full application is itself framed by another page.
import { useEffect, useState } from 'react';
import { useEditor } from '../store/editorStore';
import { useSim, toggleSim } from '../sim/ui/simStore';
import { analysisOf } from '../sim/setup';
import { useContent, resetToOrigin } from '../content/contentStore';
import { saveProject } from '../persistence/projectFiles';
import { BRAND_BY, PRODUCT_NAME } from '../brand';
import { useEmbed, shows } from './embed';
import { appUrl, encodeShare, shareUrl } from './shareLink';

/** Open the current state (snapshot plus the visitor's changes) as a shared copy in a new tab. */
async function openInStudio() {
  const s = useEditor.getState();
  const e = useEmbed.getState();
  let payload = e.payload;
  try {
    payload = await encodeShare(s.doc, e.title, s.officialLibrary);
  } catch {
    /* too large with the changes: open the original snapshot */
  }
  if (payload) window.open(shareUrl(payload), '_blank', 'noopener');
}

function fullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => undefined);
}

export function EmbedBar() {
  const { cfg, title, error } = useEmbed();
  const running = useSim((s) => s.running);
  const analysis = useEditor((s) => analysisOf(s.doc));
  const hasExplanation = useEditor((s) => !!s.doc.explanation);
  const panelOpen = useContent((s) => s.panelOpen);
  const setPanelOpen = useContent((s) => s.setPanelOpen);
  const edited = useEditor((s) => s.past.length > 0);
  const [isFull, setFull] = useState(false);
  useEffect(() => {
    const f = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  if (!cfg) return null;
  const b = 'flex h-7 shrink-0 items-center gap-1 rounded px-2 text-[12px] font-medium text-slate-600 hover:bg-slate-100 disabled:opacity-40';
  return (
    <div className="flex h-10 shrink-0 items-center gap-1 border-b border-slate-200 bg-white px-2" data-testid="embed-bar" data-mode={cfg.mode}>
      <img src={`${import.meta.env.BASE_URL}logoOnly.svg`} alt="EIM Technology" title={`${PRODUCT_NAME} ${BRAND_BY}`} className="h-5 w-5" />
      <span className="min-w-0 truncate px-1 text-[13px] font-semibold text-slate-800" data-testid="embed-title">
        {error ? PRODUCT_NAME : title}
      </span>
      <span className="hidden shrink-0 whitespace-nowrap text-[11px] text-slate-400 @min-[720px]:inline" data-testid="embed-brand">
        {PRODUCT_NAME} {BRAND_BY}
      </span>
      <span className="flex-1" />
      {!error && shows('sim') && cfg.mode !== 'editor' && (
        <button
          className={`${b} ${running ? 'bg-red-50 text-red-700 hover:bg-red-100' : 'text-emerald-700 hover:bg-emerald-50'}`}
          onClick={toggleSim}
          title={running ? 'Stop the simulation' : `Run the ${analysis === 'tran' ? 'transient' : 'DC'} simulation`}
          data-testid="sim-run"
        >
          {running ? (
            <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden>
              <rect x="2.5" y="2.5" width="9" height="9" rx="1.2" fill="currentColor" />
            </svg>
          ) : (
            <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden>
              <path d="M3.5 2.2v9.6L11.6 7z" fill="currentColor" />
            </svg>
          )}
          {running ? 'Stop' : `Run ${analysis === 'tran' ? 'Transient' : 'DC'}`}
        </button>
      )}
      {!error && hasExplanation && shows('explanation') && (
        <button className={`${b} ${panelOpen ? 'bg-slate-100' : ''}`} onClick={() => setPanelOpen(!panelOpen)} data-testid="embed-explanation">
          Explanation
        </button>
      )}
      {!error && (
        <button className={b} disabled={!edited || running} onClick={() => void resetToOrigin()} title={running ? 'Stop the simulation first' : 'Back to the embedded version'} data-testid="embed-reset">
          Reset
        </button>
      )}
      <button className={b} onClick={fullscreen} title={isFull ? 'Exit full screen' : 'Full screen'} data-testid="embed-fullscreen">
        {isFull ? 'Exit full screen' : 'Full screen'}
      </button>
      {!error && shows('open') && (
        <button className={`${b} text-blue-700 hover:bg-blue-50`} onClick={() => void openInStudio()} title={`Open an editable copy in ${PRODUCT_NAME} (new tab)`} data-testid="embed-open">
          Open in {PRODUCT_NAME} ↗
        </button>
      )}
    </div>
  );
}

/** The embed could not open its project. */
export function EmbedError() {
  const error = useEmbed((s) => s.error);
  if (!error) return null;
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-white" data-testid="embed-error">
      <div className="max-w-md rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800">
        <div className="mb-1 font-semibold">This circuit cannot be shown</div>
        {error}
      </div>
    </div>
  );
}

/** Full application: a shared copy is open (not autosaved). */
export function SharedBar() {
  const origin = useContent((s) => s.origin);
  const embed = useEmbed((s) => s.cfg);
  const running = useSim((s) => s.running);
  if (embed || origin?.kind !== 'share') return null;
  return (
    <div className="pointer-events-auto absolute left-1/2 top-2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full border border-blue-200 bg-white/95 py-1 pl-3 pr-1 text-[12px] text-slate-600 shadow" data-testid="shared-bar">
      <span>
        Shared copy of <b className="text-slate-800">“{origin.title}”</b> · not autosaved
      </span>
      <button className="rounded-full px-2 py-0.5 font-medium text-blue-700 hover:bg-blue-50" onClick={() => void saveProject(true)} data-testid="shared-save">
        Save a copy
      </button>
      <button className="rounded-full px-2 py-0.5 text-slate-600 hover:bg-slate-100 disabled:opacity-40" disabled={running} onClick={() => void resetToOrigin()} data-testid="shared-reset">
        Reset
      </button>
    </div>
  );
}

/** Full application shown inside someone else's frame: suggest its own tab. */
export function FramedNotice() {
  const embed = useEmbed((s) => s.cfg);
  const [framed] = useState(() => {
    try {
      return window.top !== window.self;
    } catch {
      return true;
    }
  });
  const [hidden, setHidden] = useState(false);
  if (embed || !framed || hidden) return null;
  return (
    <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1 text-[12px] text-amber-900" data-testid="framed-notice">
      {PRODUCT_NAME} works best in its own tab.
      <a className="font-medium underline" href={appUrl()} target="_blank" rel="noopener noreferrer">
        Open in a new tab
      </a>
      <button className="ml-auto text-amber-700" onClick={() => setHidden(true)} aria-label="Dismiss">
        ×
      </button>
    </div>
  );
}
