/// <reference lib="webworker" />
// Lesson Recorder frame worker: keeps the recorded video at ONE size for the whole recording.
//
// A tab changes size whenever the window is resized, moved to a screen with another scale, or the
// browser's own bars appear. Chrome / Edge's H.264 recorder does not survive a size change (every
// later frame decodes as garbage), so the frames of the captured tab are fitted here into the size
// fixed by the first frame (preset box, aspect ratio kept, never enlarged) and centred on a dark
// background when the tab's size or shape changes (never enlarged, so text stays sharp). Every frame is drawn through the same canvas, so the recorder always gets
// the same pixel format (switching between captured and drawn frames stalls the H.264 recorder).
//
// Message in: { readable: ReadableStream<VideoFrame>, writable: WritableStream<VideoFrame>,
//               resolution, bg }      (both streams transferred)
// Messages out: { op: 'ready' }, { op: 'size', w, h } at the first frame, { op: 'error', message },
// { op: 'done' } at the end.
import { fitResolution, type Resolution } from './capabilities';

interface Start {
  readable: ReadableStream<VideoFrame>;
  writable: WritableStream<VideoFrame>;
  resolution: Resolution;
  bg: string;
}
// Frames keep their capture timestamps. Shifting them (or holding frames back) does not move the
// picture against the audio: Chrome's MediaRecorder stamps frames itself (measured, 400 ms shift).


const post = (m: unknown) => (self as unknown as DedicatedWorkerGlobalScope).postMessage(m);

self.onmessage = (e: MessageEvent<Start>) => {
  const { readable, writable, resolution, bg } = e.data;
  post({ op: 'ready' });
  let W = 0;
  let H = 0;
  let g: OffscreenCanvasRenderingContext2D | null = null;
  let canvas: OffscreenCanvas | null = null;
  const fit = new TransformStream<VideoFrame, VideoFrame>({
    transform(frame, ctl) {
      const fw = frame.displayWidth;
      const fh = frame.displayHeight;
      if (!W) {
        const o = fitResolution(fw, fh, resolution);
        W = o.w;
        H = o.h;
        canvas = new OffscreenCanvas(W, H);
        g = canvas.getContext('2d', { alpha: false });
        post({ op: 'size', w: W, h: H });
      }
      // Never enlarged: a smaller tab is shown at its own size (sharp text), centred.
      const k = Math.min(1, W / fw, H / fh);
      const dw = Math.round(fw * k);
      const dh = Math.round(fh * k);
      g!.fillStyle = bg;
      g!.fillRect(0, 0, W, H);
      g!.imageSmoothingQuality = 'high';
      g!.drawImage(frame, Math.floor((W - dw) / 2), Math.floor((H - dh) / 2), dw, dh);
      const out = new VideoFrame(canvas!, { timestamp: frame.timestamp, ...(frame.duration ? { duration: frame.duration } : {}) });
      frame.close();
      ctl.enqueue(out);
    },
  });
  readable
    .pipeThrough(fit)
    .pipeTo(writable)
    .catch((err: unknown) => post({ op: 'error', message: err instanceof Error ? `${err.name}: ${err.message}` : String(err) }))
    .finally(() => post({ op: 'done' }));
};
