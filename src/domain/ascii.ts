import { durationTicks, type TabScore } from './score';
import { pitchClassName, tuningLabel } from './tuning';

/** Plain-text tab, spaced by time. */
export function toAscii(score: TabScore, width = 78): string {
  const names = score.tuning.map((p) => pitchClassName(p).padEnd(2));
  const lines = [
    score.title + (score.artist ? ` by ${score.artist}` : ''),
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
