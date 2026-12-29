/** Builds alphaTab's model from ours. One way only: the result is thrown away after rendering. */
import * as alphaTab from '@coderline/alphatab';
import { isUnsure } from '../editor/commands';
import type { TabNote, Technique } from '../domain/score';
import { partScore, type Part, type Song } from '../domain/song';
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

function trackTex(part: Part): string {
  const head = [
    `\\track ${text(part.name)} { instrument "Acoustic Guitar Steel" }`,
    '\\staff {score tabs}',
    `\\tuning (${part.tuning.map(pitchName).join(' ')})`,
    ...(part.capo ? [`\\capo ${part.capo}`] : []),
  ];
  let sig = '';
  const bars = part.bars.map((b) => {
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

export function toAlphaTex(song: Song): string {
  return [
    `\\title ${text(song.title)}`,
    ...(song.artist ? [`\\artist ${text(song.artist)}`] : []),
    `\\tempo ${Math.round(song.tempoBpm)}`,
    ...song.parts.map(trackTex),
  ].join('\n');
}

/** alphaTab balance runs from 0 (left) to 16 (right). */
const BALANCE_LEFT = 4;
const BALANCE_RIGHT = 12;

export interface RenderColors {
  unsure: string;
}

export function toAlphaTab(
  song: Song,
  settings: alphaTab.Settings,
  opts: { unsureBelow?: number; colors?: RenderColors; sync?: SyncPoint[] } = {},
): alphaTab.model.Score {
  const importer = new alphaTab.importer.AlphaTexImporter();
  importer.logErrors = false;
  importer.initFromString(toAlphaTex(song), settings);
  const out = importer.readScore();
  // Two guitars sit slightly left and right so they can be told apart by ear.
  if (song.parts.length > 1)
    out.tracks.forEach((t, i) => (t.playbackInfo.balance = i === 0 ? BALANCE_LEFT : BALANCE_RIGHT));
  if (opts.unsureBelow && opts.colors) {
    const color = alphaTab.model.Color.fromJson(opts.colors.unsure);
    song.parts.forEach((_, i) => {
      const score = partScore(song, i);
      const bars = out.tracks[i]!.staves[0]!.bars;
      score.bars.forEach((b, bi) =>
        b.beats.forEach((x, k) => {
          const target = bars[bi]?.voices[0]?.beats[k];
          for (const n of x.notes) {
            if (!target || !isUnsure(n, opts.unsureBelow!)) continue;
            // alphaTab counts strings from the lowest.
            const string = score.tuning.length - n.string + 1;
            const note = target.notes.find((t) => t.string === string);
            if (!note) continue;
            note.style = new alphaTab.model.NoteStyle();
            note.style.colors.set(alphaTab.model.NoteSubElement.GuitarTabFretNumber, color);
          }
        }),
      );
    });
  }
  if (opts.sync?.length) out.applyFlatSyncPoints(flatSync(opts.sync, song.parts[0]!.bars.length));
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

export function toGuitarPro(song: Song): Uint8Array {
  const settings = new alphaTab.Settings();
  return new alphaTab.exporter.Gp7Exporter().export(toAlphaTab(song, settings), settings);
}
