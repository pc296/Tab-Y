const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

export interface TuningPreset {
  id: string;
  name: string;
  pitches: number[];
}

export const TUNINGS: TuningPreset[] = [
  { id: 'standard', name: 'Standard (E)', pitches: [64, 59, 55, 50, 45, 40] },
  { id: 'eb', name: 'E flat (half step down)', pitches: [63, 58, 54, 49, 44, 39] },
  { id: 'd', name: 'D standard (whole step down)', pitches: [62, 57, 53, 48, 43, 38] },
  { id: 'dropd', name: 'Drop D', pitches: [64, 59, 55, 50, 45, 38] },
  { id: 'dropdb', name: 'Drop D flat', pitches: [63, 58, 54, 49, 44, 37] },
  { id: 'dadgad', name: 'DADGAD', pitches: [62, 57, 55, 50, 45, 38] },
  { id: 'openg', name: 'Open G', pitches: [62, 59, 55, 50, 43, 38] },
  { id: 'opend', name: 'Open D', pitches: [62, 57, 54, 50, 45, 38] },
];

export const STANDARD = TUNINGS[0]!.pitches;

export function pitchName(midi: number): string {
  return `${NAMES[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

export function pitchClassName(midi: number): string {
  return NAMES[((midi % 12) + 12) % 12]!;
}

export function findPreset(pitches: number[]): TuningPreset | undefined {
  return TUNINGS.find(
    (t) => t.pitches.length === pitches.length && t.pitches.every((p, i) => p === pitches[i]),
  );
}

export function tuningLabel(pitches: number[]): string {
  return findPreset(pitches)?.name ?? [...pitches].reverse().map(pitchClassName).join(' ');
}
