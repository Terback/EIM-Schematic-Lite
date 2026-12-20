# Lesson Recorder (V2.1)

A teacher records the EEDraw tab (the whole interface, not only the canvas) with optional
microphone narration and downloads one video file. Everything runs in the browser: no upload,
no account, no cloud service, no conversion server.

Code: `src/recorder/` — `capabilities.ts` (pure: formats, sizes, names, checks), `session.ts`
(capture, audio, MediaRecorder, store), `storage.ts` + `storageWorker.ts` (OPFS),
`frameWorker.ts` (fixed output size), `mp4.ts` (header duration), `RecorderUi.tsx` (toolbar
control, dialogs, countdown). Tests: `src/recorder/recorder.test.ts`, `e2e/recorder.mjs`.

## Flow

1. **Record** (toolbar, next to Share) opens the settings dialog. The microphone is opened only
   while "Microphone narration" is switched on (level meter, device list).
2. **Start recording** asks the browser to share a tab (`getDisplayMedia` with
   `preferCurrentTab`, `displaySurface: 'browser'`, `selfBrowserSurface: 'include'`,
   `surfaceSwitching: 'exclude'`, `monitorTypeSurfaces: 'exclude'`, `systemAudio: 'exclude'`).
3. **Only this tab** is accepted: a window or screen (`displaySurface !== 'browser'`) is refused;
   another tab is refused by Region Capture (`track.cropTo` works only on a capture of this very
   tab) and, where that is missing, by the Capture Handle API. A refused capture is stopped at
   once and the dialog explains that the EEDraw tab must be chosen.
4. Countdown (Off / 3 s / 5 s; Esc cancels). Its overlay is removed before the first frame is
   recorded.
5. While recording, the Record button becomes a compact control (red dot, time, Pause / Resume,
   microphone mute, Stop). **Editing is never locked**: drawing, simulation, Playback, Examples,
   zoom, panel resizing and every dialog keep working. The document, history, simulation and
   exports are never touched by the recorder.
6. Stop (or the browser's own "Stop sharing") finishes the file; every track and the audio graph
   are stopped first. The completion dialog shows a preview, duration, actual resolution, frame
   rate, format, size and audio, with Download / Discard / Close.

## Video

- **One output size for the whole recording.** Chrome / Edge's H.264 recorder corrupts every
  frame after the source size changes (window resized, moved to another display scale). The
  captured frames therefore pass through `frameWorker.ts` (Insertable Streams:
  `MediaStreamTrackProcessor` → `OffscreenCanvas` → `MediaStreamTrackGenerator`): the size is
  fixed by the first frame (fitted into the preset, aspect ratio kept, never enlarged) and later
  frames are centred on a dark background, never enlarged. Every frame goes through the canvas
  (switching between captured and drawn frames stalls the recorder).
- Presets: 720p, 1080p (default), 1440p, Original. The preset is a maximum box: a smaller tab is
  never enlarged, so the completion dialog shows the real size of the file.
- 30 FPS (default) or 60 FPS maximum; tab capture sends frames when the page changes, so the
  frame rate is variable and the dialog says so.
- Bit rate about 4 Mbit/s at 1080p / 30 FPS, scaled by pixels (bounded 1.5–16 Mbit/s); screen
  content is mostly still, so files are much smaller (≈ 5 MB per minute in tests).

## Format

- Runtime detection with `MediaRecorder.isTypeSupported`, in this order:
  `video/mp4;codecs=avc3.42E01F,mp4a.40.2` (H.264 + AAC with parameter sets in the stream),
  `avc1` variants, `video/mp4`, then WebM (VP9 / VP8 + Opus).
- `avc3` comes first because Chrome / Edge may reconfigure the H.264 encoder during a recording;
  with `avc1` the rest of the file is then unreadable (the browser logs exactly this and
  recommends `avc3`). Windows' Media Foundation reads and decodes the `avc3` files (verified:
  Explorer length, size, frame rate and a decoded thumbnail).
- The browser writes fragmented MP4 with no duration in the header. When the recording
  finishes, `mp4.ts` writes the real duration into the existing header fields (`mvhd`, `tkhd`,
  `mdhd`, `mehd`) in place: no byte moves. Players then show the length and can seek.
- The file extension always follows the container the browser actually produced. A WebM file is
  never renamed `.mp4`.
- **Client-side MP4 conversion was investigated and not adopted:** ffmpeg.wasm is a large
  download and needs cross-origin isolation (COOP / COEP headers), which GitHub Pages cannot set;
  a WebCodecs remux would add a new dependency and re-encode or re-mux hours of video in the
  page. Current Chrome and Edge record MP4 directly, so WebM is only a fallback. Cloud
  conversion is excluded by design.

## Audio

- Microphone (echo cancellation, noise suppression, automatic gain) and the tab's own sound
  (no voice processing, still heard locally). Combinations: none, microphone, tab sound, both.
- The microphone alone at 100 % volume is recorded as it is. Tab sound (alone or with the
  microphone) and any other volume go through Web Audio and are mixed into one track (never played
  back, so no echo or feedback).
- **Sync.** Measured with real tab sound (a tone and a full-screen flash at the same instant, five
  per run, the video scanned frame by frame), Edge 159 on Windows, `e2e/recorder.mjs` suites
  `sync` (tab sound) and `sync-mix` (real microphone + tab sound):
  - through Web Audio: audio after the picture by 26–127 ms for single events, run medians
    53–120 ms, in every run (8 / 8 consecutive `sync` runs of the final build, plus the
    `sync-mix` runs). This is within the ITU-R BT.1359 detectability threshold (audio 125 ms late)
    at the median; the values include the browser's own playback delay of the test tone.
  - recorded directly, tab sound was usually 15–80 ms late, but in 3 of 25 runs (2 of the last 8) its first
    data reached the recorder late and the WHOLE sound track came out 100–240 ms early (beyond the
    BT.1359 acceptability limit of 90 ms early). That is why tab sound always goes through Web
    Audio. Opening the tab's audio output before recording did not prevent it.
  - The page cannot shift the picture to compensate: holding frames back and shifting frame
    timestamps (tested up to 400 ms) did not change the recorded offset, because MediaRecorder
    stamps the frames itself.
  - **Not measured:** the microphone's own path (narration alone at 100 %, recorded directly).
    The test cannot produce a reference sound on the microphone that is tied to the picture;
    the microphone's device is already running (level meter) when recording starts, so the late
    start seen with tab sound is not expected, but it has not been verified.
- Mute = microphone gain 0 (mix) or a disabled track (direct): recorded as silence.
- A disconnected microphone shows a warning; the recording continues without narration.

## Storage and long lessons

- Chunks (`MediaRecorder.start(1000)`) go to the origin private file system through a worker
  with a synchronous access handle, written in place and flushed per chunk. Memory stays flat
  (heap measured during a 60-minute recording). Browsers without it keep chunks in memory and
  the dialog warns (≈ 15 minutes recommended there).
- **Measured long recordings** (Edge 159, Windows 11, real recordings of the RC low-pass example
  with simulation runs, pan / zoom and a narration file as the microphone, 1080p preset, tab
  1772 × 1036; suite `long:<min>`):

  | Length | File | Duration (decoded / MP4 header / Windows) | JS heap | Max event-loop lag |
  | --- | --- | --- | --- | --- |
  | 5 min | 26.7 MB | 301.1 s / 301.1 s / 00:05:01 | 10.8 → max 13.3 MB | 0.2 ms |
  | 15 min | 75.7 MB | 902.2 s / 902.2 s / 00:15:02 | 12.5 → max 14.1 MB | 0.1 ms |
  | 30 min | 160.8 MB | 1804.7 s / 1804.7 s / 00:30:04 | 10.7 → max 13.7 MB | 0.5 ms |
  | 60 min | 186.1 MB | 3603.1 s / correct / 01:00:03 | 10.7 → max 15.4 MB | 1.1 ms |

  Narration was present in the last fragments of every file; start, middle and end frames were
  live and different. The 5 / 15 / 30-minute runs used the final build. **The 60-minute run was
  made before the final changes to the audio routing (tab sound always through Web Audio) and to
  empty recordings;** the microphone-only path it used is unchanged, and it was not repeated.
- `navigator.storage.estimate()` gives the room shown in the dialog; a full disk stops the
  recording and keeps everything written so far.
- One stored recording (`<namespace>-recordings/recording.<ext>` + `recording.json`). It is
  replaced by the next recording (the dialog warns if it was not downloaded) or deleted by
  Discard. Leaving the page while recording asks for confirmation.
- **Interruption (reload / closed tab):** the fragments written before stay on disk; at the next
  start EEDraw offers the recovered video (tested: a 7 s recording reloaded mid-way recovered
  6.8 s that play). Its duration is the last value saved (every 5 s), marked "about". The browser
  writes MP4 fragments every few seconds, so the last seconds before an interruption can be
  lost. A crash of the whole browser was not tested.
- Another tab recording at the same time holds a Web Lock, so a second tab never treats its
  file as abandoned.

## Privacy

- Capture only after Start; microphone only while it is switched on; a clear red indicator while
  recording (plus the browser's own sharing indicator); every track stopped on stop, failure,
  cancel and Discard.
- Recording is not offered in embeds (any mode) or when EEDraw runs inside another page's frame.
- Settings are a local preference (`schematic-lite:recorder`), never in projects, links or embeds.

## Browsers

| Browser | Status |
| --- | --- |
| Edge (Windows) | Supported: MP4 (H.264 + AAC, `avc3`), tab-only check by Region Capture, fixed-size pipeline, OPFS. Tested with real recordings (Edge 159: every suite; 5, 15, 30 and 60 minutes). |
| Chrome (Windows) | Supported, same engine. Tested with real recordings (Chrome 159, `REC_BROWSER=chrome`: suites `basic` and `sync`). |
| Chrome (macOS) | Same engine and APIs; not tested on a Mac. |
| Firefox | No tab capture (only windows and screens): the recording is refused with the explanation. Not tested here (not installed). |
| Safari | No tab capture: refused with the explanation. Not tested. |
| Mobile browsers | No screen capture: not supported. |

## Known limitations

- Tab capture is Chromium only; elsewhere recording is refused rather than recording a window.
- The test switches used for automated tests replace the tab sound with a synthetic source, so
  A/V sync is measured in a separate run without them (`sync`, `sync-mix` suites).
- Microphone-to-picture sync (microphone alone at 100 %, recorded directly) was not measured: the
  tests have no physical sound source tied to the picture. With tab sound or another volume the
  microphone goes through the measured Web Audio path (about 0.1 s late).
- Recordings that include tab sound are about 0.1 s behind the picture (measured, within the
  BT.1359 detectability threshold at the median); this cannot be compensated from the page.
- Stopping within a fraction of a second of the start can leave no video at all: EEDraw then
  says that nothing was saved instead of offering an empty file.
- Interrupted recordings lose the last few seconds (unwritten fragment) and keep an approximate
  duration.
- WebM files (fallback only) have no duration in their header.
