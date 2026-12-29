/// <reference lib="webworker" />
import { hear } from './hear';
import { openModel } from './session';
import type { Focus, Hearing } from './types';

export interface JobIn {
  channels: Float32Array[];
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
    const hearing = await hear(e.data.channels, e.data.focus, run, (fraction) =>
      post({ type: 'progress', fraction }),
    );
    post({ type: 'done', hearing });
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
  }
};
