/** Builds alphaTab's model from ours. One way only: the result is thrown away after rendering. */
import * as alphaTab from '@coderline/alphatab';
import { isUnsure } from '../editor/commands';
import type { TabNote, TabScore, Technique } from '../domain/score';
import type { SyncPoint } from '../domain/sync';
import { pitchName } from '../domain/tuning';

const EFFECT: Record<Technique, string> = {
  hammer: 'h',
  slide: 'sl',
  bend: 'b (0 4)',
  vibrato: 'v',
  palmMute: 'pm',
  letRing: 'lr',
  dead: '',
};

function text(s: string): string {
  return `"${s
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/[\r\n]+/g, ' ')}"`;
}

function noteTex(n: TabNote): string {
  if (n.tie) return `-.${n.string}`;
  const fx = (n.tech ?? []).map((t) => EFFECT[t]).filter(Boolean);
  const fret = n.tech?.includes('dead') ? 'x' : String(n.fret);
  return `${fret}.${n.string}${fx.length ? `{${fx.join(' ')}}` : ''}`;
}

export function toAlphaTex(score: TabScore): string {
  const head = [
    `\\title ${text(score.title)}`,
    ...(score.artist ? [`\\artist ${text(score.artist)}`] : []),
    `\\tempo ${Math.round(score.tempoBpm)}`,
    '\\track "Guitar" { instrument "Acoustic Guitar Steel" }',
    '\\staff {score tabs}',
    `\\tuning (${score.tuning.map(pitchName).join(' ')})`,
    ...(score.capo ? [`\\capo ${score.capo}`] : []),
  ];
  let sig = '';
  const bars = score.bars.map((b) => {
    const s = `\\ts (${b.timeSig[0]} ${b.timeSig[1]}) `;
    const pre = s === sig ? '' : s;
    sig = s;
    const beats = b.beats.map((x) => {
      const fx = [x.dots ? 'd' : '', x.tuplet ? 'tu 3' : ''].filter(Boolean).join(' ');
      const body = x.notes.length ? `(${x.notes.map(noteTex).join(' ')})` : 'r';
      return `${body}.${x.value}${fx ? `{${fx}}` : ''}`;
    });
    return pre + beats.join(' ');
  });
  return `${head.join('\n')}\n${bars.join(' |\n')}`;
}

export interface RenderColors {
  unsure: string;
}

export function toAlphaTab(
  score: TabScore,
  settings: alphaTab.Settings,
  opts: { unsureBelow?: number; colors?: RenderColors; sync?: SyncPoint[] } = {},
): alphaTab.model.Score {
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.logErrors = false;
  importer.initFromString(toAlphaTex(score), settings);
  const out = importer.readScore();
  if (opts.unsureBelow && opts.colors) {
    const color = alphaTab.model.Color.fromJson(opts.colors.unsure);
    const bars = out.tracks[0]!.staves[0]!.bars;
    score.bars.forEach((b, bi) =>
      b.beats.forEach((x, i) => {
        const target = bars[bi]?.voices[0]?.beats[i];
        for (const n of x.notes) {
          if (!target || !isUnsure(n, opts.unsureBelow!)) continue;
          // alphaTab counts strings from the lowest.
          const note = target.notes.find((t) => t.string === score.tuning.length - n.string + 1);
          if (!note) continue;
          note.style = new alphaTab.model.NoteStyle();
          note.style.colors.set(alphaTab.model.NoteSubElement.GuitarTabFretNumber, color);
        }
      }),
    );
  }
  if (opts.sync?.length) out.applyFlatSyncPoints(flatSync(opts.sync, score.bars.length));
  return out;
}

export function flatSync(points: SyncPoint[], barCount: number) {
  return points
    .filter((p) => p.bar < barCount)
    .map((p) => ({
      barIndex: p.bar,
      barPosition: 0,
      barOccurence: 0,
      millisecondOffset: p.timeMs,
    }));
}

export function toGuitarPro(score: TabScore): Uint8Array {
  const settings = new alphaTab.Settings();
  return new alphaTab.exporter.Gp7Exporter().export(toAlphaTab(score, settings), settings);
}
