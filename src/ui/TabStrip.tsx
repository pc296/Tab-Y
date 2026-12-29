import { beatStartTicks, barTicks } from '../domain/score';
import type { Song } from '../domain/song';

/** The first bars that have notes, drawn small. Lets you spot a song by its opening. */
export function TabStrip({ song }: { song: Song }) {
  const score = song.parts[0]!;
  const strings = score.tuning.length;
  const first = Math.max(
    0,
    score.bars.findIndex((b) => b.beats.some((x) => x.notes.length)),
  );
  const bars = score.bars.slice(first, first + 3);
  const W = 420;
  const gap = 9;
  const H = gap * (strings - 1) + 14;
  const bw = W / 3;
  return (
    <svg className="strip" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      {Array.from({ length: strings }, (_, i) => (
        <line key={i} x1="0" x2={W} y1={7 + i * gap} y2={7 + i * gap} />
      ))}
      {bars.map((bar, b) => (
        <g key={b}>
          <line
            className="barline"
            x1={(b + 1) * bw - 0.5}
            x2={(b + 1) * bw - 0.5}
            y1="7"
            y2={H - 7}
          />
          {bar.beats.flatMap((x, i) =>
            x.notes
              .filter((n) => !n.tie)
              .map((n) => {
                const cx =
                  b * bw + 9 + (beatStartTicks(bar, i) / barTicks(bar.timeSig)) * (bw - 12);
                const cy = 7 + (n.string - 1) * gap;
                return (
                  <g key={`${i}-${n.string}`}>
                    <rect x={cx - 5} y={cy - 4.5} width={n.fret > 9 ? 13 : 9} height="9" />
                    <text x={cx - 0.5 + (n.fret > 9 ? 2 : 0)} y={cy + 3.4}>
                      {n.fret}
                    </text>
                  </g>
                );
              }),
          )}
        </g>
      ))}
    </svg>
  );
}
