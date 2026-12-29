/// <reference lib="webworker" />
import { hear, hearPair } from './hear';
import { openModel } from './session';
import type { Focus, Hearing } from './types';

export interface JobIn {
  channels: Float32Array[];
  /** A second recording with the other guitar in it. */
  second?: Float32Array[];
  focus: Focus;
  modelUrl: string;
}
export type JobOut =
  | { type: 'progress'; fraction: number }
  | { type: 'done'; hearing: Hearing }
  | { type: 'error'; message: string };

const post = (m: JobOut) => (self as unknown as Worker).postMessage(m);

self.onmessage = async (e: MessageEvent<JobIn>) => {
  try {
    const res = await fetch(e.data.modelUrl);
    if (!res.ok)
      throw new Error('The note model could not be loaded. Check your connection and try again.');
    const run = await openModel(new Uint8Array(await res.arrayBuffer()));
    const { channels, second, focus } = e.data;
    const progress = (fraction: number) => post({ type: 'progress', fraction });
    const hearing = second
      ? await hearPair(channels, second, run, progress)
      : await hear(channels, focus, run, progress);
    post({ type: 'done', hearing });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
