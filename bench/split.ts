/** Scores the two-guitar split on generated audio. Usage: npx tsx bench/split.ts */
import { readFileSync } from 'node:fs';
import { STANDARD } from '../src/domain/tuning';
import { cleanNotes } from '../src/transcribe/clean';
import { hear } from '../src/transcribe/hear';
import { openModel } from '../src/transcribe/session';
import { leanShare } from '../src/transcribe/stereo';
import { twoGuitars, type Pluck } from '../tests/synth';

const run = await openModel(new Uint8Array(readFileSync('public/models/basic-pitch.onnx')));
for (const spread of [1, 0.7, 0.5, 0.3, 0.15]) {
  const s = twoGuitars(spread);
  const h = await hear([s.l, s.r], 'split', run);
  const notes = cleanNotes(h.notes, STANDARD, 0, 0.5);
  const near = (list: Pluck[], n: { pitch: number; startS: number }) =>
    list.some((p) => p.pitch === n.pitch && Math.abs(p.t - n.startS) < 0.06);
  let right = 0;
  let wrong = 0;
  let middle = 0;
  for (const n of notes) {
    const [a, b] = [near(s.left, n), near(s.right, n)];
    if (!a && !b) continue;
    if (n.side === 'center') middle++;
    else if (n.side === 'both' ? a && b : n.side === 'left' ? a : b) right++;
    else wrong++;
  }
  const all = right + wrong + middle;
  const sung = notes.filter((n) => near(s.mid, n));
  console.log(
    `spread ${spread}: right guitar ${((100 * right) / all).toFixed(0)}%, wrong ${((100 * wrong) / all).toFixed(0)}%, called centered ${((100 * middle) / all).toFixed(0)}%; middle sound kept apart ${sung.filter((n) => n.side === 'center').length}/${sung.length}; lean ${leanShare(h.notes).toFixed(2)}`,
  );
}
