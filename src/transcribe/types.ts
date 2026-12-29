export interface RawNote {
  startS: number;
  endS: number;
  pitch: number;
  /** Model activation, 0 to 1. */
  amp: number;
}

export type Focus = 'mix' | 'sides' | 'left' | 'right';
export type Grid = 'sixteenth' | 'eighth' | 'triplet';

export interface DraftSettings {
  tempoBpm: number;
  timeSig: [number, number];
  /** Moves bar lines by whole beats. */
  beatShift: number;
  grid: Grid;
  /** 0 keeps only strong notes, 1 keeps everything the model heard. */
  sensitivity: number;
  tuning: number[];
  capo: number;
}

/** What transcription heard. Kept with the tab so the layout can be redone without the audio. */
export interface Hearing {
  notes: RawNote[];
  /** Attack strength per frame, used to place beats. */
  envelope: Float32Array;
  envelopeRate: number;
  durationS: number;
  focus: Focus;
}
