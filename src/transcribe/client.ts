import { MODEL_RATE } from './basic-pitch';
import type { JobIn, JobOut } from './worker';
import type { Focus, Hearing } from './types';

export const MAX_MINUTES = 15;

/** Decode to 22,050 Hz. The context's own rate makes the browser resample properly. */
export async function decodeAudio(file: Blob): Promise<Float32Array[]> {
  const ctx = new OfflineAudioContext(2, 1, MODEL_RATE);
  let buf: AudioBuffer;
  try {
    buf = await ctx.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error(
      'This file could not be read as audio. Use an MP3, M4A, WAV, FLAC or OGG file without copy protection.',
    );
  }
  if (buf.duration > MAX_MINUTES * 60)
    throw new Error(
      `This recording is longer than ${MAX_MINUTES} minutes. Trim it to the part you need.`,
    );
  if (buf.duration < 1) throw new Error('This recording is shorter than one second.');
  return Array.from({ length: Math.min(2, buf.numberOfChannels) }, (_, i) => buf.getChannelData(i));
}

export function transcribe(
  channels: Float32Array[],
  focus: Focus,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<Hearing> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    const stop = () => {
      worker.terminate();
      signal.removeEventListener('abort', abort);
    };
    const abort = () => {
      stop();
      reject(new DOMException('Cancelled', 'AbortError'));
    };
    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort);
    worker.onmessage = (e: MessageEvent<JobOut>) => {
      const m = e.data;
      if (m.type === 'progress') return onProgress(m.fraction);
      stop();
      if (m.type === 'done') resolve(m.hearing);
      else reject(new Error(m.message));
    };
    worker.onerror = (e) => {
      stop();
      reject(new Error(e.message || 'Transcription stopped unexpectedly.'));
    };
    const job: JobIn = {
      channels,
      focus,
      modelUrl: new URL('models/basic-pitch.onnx', document.baseURI).href,
    };
    worker.postMessage(job);
  });
}
