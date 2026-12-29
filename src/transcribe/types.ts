export interface RawNote {
  startS: number;
  endS: number;
  pitch: number;
  /** Model activation, 0 to 1. */
  amp: number;
  /** Where it sat in the stereo picture. Only set when listening for two guitars. */
  side?: NoteSide;
}

/** "both" is the same note from two places. "center" is one source in the middle. */
export type NoteSide = 'left' | 'right' | 'both' | 'center';

export type Focus = 'mix' | 'sides' | 'left' | 'right' | 'split';
export type Grid = 'sixteenth' | 'eighth' | 'triplet';

export interface DraftSettings {
  tempoBpm: number;
  timeSig: [number, number];
  /** Moves bar lines by whole beats. */
  beatShift: number;
  grid: Grid;
  /** 0 keeps only strong notes, 1 keeps everything the model heard. */
  sensitivity: number;
  /** One entry per guitar. */
  parts: { tuning: number[]; capo: number }[];
  /** With two guitars, who gets the notes from the middle of the stereo picture. */
  center: CenterNotes;
  /** Put the right side on Guitar 1. */
  swap: boolean;
}

export type CenterNotes = 'out' | 'first' | 'second';

/** What transcription heard. Kept with the tab so the layout can be redone without the audio. */
export interface Hearing {
  notes: RawNote[];
  /** Attack strength per frame, used to place beats. */
  envelope: Float32Array;
  envelopeRate: number;
  durationS: number;
  focus: Focus;
}
