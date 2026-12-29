import * as ort from 'onnxruntime-web/wasm';
import type { RunWindow } from './basic-pitch';

/** Load the note model. Single-threaded on purpose: see ADR-0005. */
export async function openModel(model: Uint8Array): Promise<RunWindow> {
  ort.env.wasm.numThreads = 1;
  const s = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  const input = s.inputNames[0]!;
  return async (win) => {
    const out = await s.run({ [input]: new ort.Tensor('float32', win, [1, win.length, 1]) });
    return {
      note: out['StatefulPartitionedCall:1']!.data as Float32Array,
      onset: out['StatefulPartitionedCall:2']!.data as Float32Array,
    };
  };
}
