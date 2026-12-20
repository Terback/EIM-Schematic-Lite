// Opening a shared link or an embed (V2). The shared project opens as an untitled, editable copy;
// Reset returns to the snapshot in the link. The recipient's own autosaved work is never replaced:
// while a shared copy is open nothing is autosaved (Save keeps a copy as a file), and an embed
// never reads or writes the session at all.
import { useEditor } from '../store/editorStore';
import { openContent, useContent } from '../content/contentStore';
import { selectViews } from '../content/exampleViews';
import { decodeShare, sharedFileName, ShareError } from './shareLink';
import { useEmbed, shows } from './embed';

/** Open a link payload. Returns an error message, or null when it opened. */
export async function openShared(payload: string): Promise<string | null> {
  const s = useEditor.getState();
  try {
    const shared = await decodeShare(payload, s.officialLibrary);
    const embed = useEmbed.getState().cfg;
    // Embeds show only the chosen views (an Example Library project has both drawings).
    const doc = embed ? selectViews(shared.doc, { schematic: shows('schematic'), breadboard: shows('breadboard'), explanation: shows('explanation') }) : shared.doc;
    await openContent(doc, sharedFileName(shared.title), { kind: 'share', title: shared.title });
    if (embed) {
      useEmbed.setState({ title: shared.title, payload, snapshot: doc });
      // A narrow frame starts with the explanation collapsed, so the circuit has the room.
      useContent.getState().setPanelOpen(shows('explanation') && window.innerWidth >= 1000);
    } else {
      s.showToast(`Opened a shared copy of “${shared.title}”. It is not autosaved: Save keeps your own copy.`);
    }
    return null;
  } catch (e) {
    const msg = e instanceof ShareError ? e.message : `The shared project could not be opened (${(e as Error).message}).`;
    if (useEmbed.getState().cfg) useEmbed.setState({ error: msg });
    return msg;
  }
}

/** A shared copy is open (autosave stays off so the recipient's own work is kept). */
export const sharedCopyOpen = () => useContent.getState().origin?.kind === 'share';
