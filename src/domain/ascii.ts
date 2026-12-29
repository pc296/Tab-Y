import { durationTicks, type TabScore } from './score';
import { partScore, type Song } from './song';
import { pitchClassName, tuningLabel } from './tuning';

/** Plain-text tab. Two guitars are written one after the other. */
export function toAscii(song: Song, width = 78): string {
  const head = song.title + (song.artist ? ` by ${song.artist}` : '');
  const parts = song.parts.map((p, i) => {
    const name = song.parts.length > 1 ? [p.name] : [];
    return [...name, partAscii(partScore(song, i), width)].join('\n');
  });
  return [head, ...parts].join('\n');
}

/** Spaced by time. */
function partAscii(score: TabScore, width: number): string {
  const names = score.tuning.map((p) => pitchClassName(p).padEnd(2));
  const lines = [
    `Tuning: ${tuningLabel(score.tuning)}${score.capo ? `, capo ${score.capo}` : ''}. Tempo: ${score.tempoBpm}`,
    '',
  ];
  let rows = names.map((n) => `${n}|`);
  const flush = () => {
    if (rows[0]!.length > 3) lines.push(...rows, '');
    rows = names.map((n) => `${n}|`);
  };
  for (const bar of score.bars) {
    const unit = Math.min(480, ...bar.beats.map((b) => durationTicks(b)));
    const cells = score.tuning.map(() => '-');
    for (const b of bar.beats) {
      const cols = Math.max(1, Math.round(durationTicks(b) / unit));
      const texts = score.tuning.map((_, s) => {
        const n = b.notes.find((x) => x.string === s + 1);
        if (!n || n.tie) return '';
        return n.tech?.includes('dead') ? 'x' : String(n.fret);
      });
      const w = Math.max(cols * 2, Math.max(...texts.map((t) => t.length)) + 1);
      texts.forEach((t, s) => (cells[s] += t.padEnd(w, '-')));
    }
    if (rows[0]!.length + cells[0]!.length + 1 > width && rows[0]!.length > 3) flush();
    rows = rows.map((r, s) => `${r}${cells[s]}|`);
  }
  flush();
  return lines.join('\n');
}
