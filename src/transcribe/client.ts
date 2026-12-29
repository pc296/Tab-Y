import { MODEL_RATE } from './basic-pitch';
import type { JobIn, JobOut } from './worker';
import type { Focus, Hearing } from './types';

export const MAX_MINUTES = 15;

/** Decode to 22,050 Hz. The context's own rate makes the browser resample properly. */
export async function decodeAudio(file: Blob, rate = MODEL_RATE): Promise<Float32Array[]> {
  const ctx = new OfflineAudioContext(2, 1, rate);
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
  second?: Float32Array[],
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
      ...(second ? { second } : {}),
      modelUrl: new URL('models/basic-pitch.onnx', document.baseURI).href,
    };
    worker.postMessage(job);
  });
}

const MIX_RATE = 44100;

/** One file to play along with, from a separate recording of each guitar: first left, second right. */
export async function mixPair(first: Blob, second: Blob): Promise<Blob> {
  const mono = async (f: Blob) => {
    const c = await decodeAudio(f, MIX_RATE);
    return c.length > 1 ? c[0]!.map((v, i) => (v + c[1]![i]!) / 2) : c[0]!;
  };
  const a = await mono(first);
  const b = await mono(second);
  const n = Math.max(a.length, b.length);
  const out = new DataView(new ArrayBuffer(44 + n * 4));
  const word = (at: number, s: string) =>
    [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF');
  out.setUint32(4, 36 + n * 4, true);
  word(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 2, true);
  out.setUint32(24, MIX_RATE, true);
  out.setUint32(28, MIX_RATE * 4, true);
  out.setUint16(32, 4, true);
  out.setUint16(34, 16, true);
  word(36, 'data');
  out.setUint32(40, n * 4, true);
  const put = (at: number, v: number) =>
    out.setInt16(at, Math.max(-1, Math.min(1, v)) * 32767, true);
  for (let i = 0; i < n; i++) {
    const [x, y] = [a[i] ?? 0, b[i] ?? 0];
    put(44 + i * 4, x * 0.75 + y * 0.25);
    put(46 + i * 4, x * 0.25 + y * 0.75);
  }
  return new Blob([out], { type: 'audio/wav' });
}
