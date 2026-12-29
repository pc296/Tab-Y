import type { Duration, DurationValue, Technique } from '../domain/score';

export interface KeyActions {
  playPause(): void;
  left(): void;
  right(): void;
  up(): void;
  down(): void;
  firstBeat(): void;
  fret(n: number): void;
  remove(): void;
  clearBeat(): void;
  duration(change: (d: Duration) => Duration | null): void;
  split(): void;
  toString(dir: 1 | -1): void;
  inTime(dir: 1 | -1): void;
  tie(): void;
  technique(t: Technique): void;
  insertBar(): void;
  deleteBar(): void;
  copyBar(): void;
  pasteBar(): void;
  confirm(): void;
  nextUnsure(): void;
  prevUnsure(): void;
  /** Send the note, or the whole beat, to the other guitar. */
  otherGuitar(wholeBeat: boolean): void;
  hear(): void;
  undo(): void;
  redo(): void;
}

export const longer = (d: Duration): Duration | null =>
  d.value === 1 ? null : { ...d, value: (d.value / 2) as DurationValue };
export const shorter = (d: Duration): Duration | null =>
  d.value === 32 ? null : { ...d, value: (d.value * 2) as DurationValue };
export const dot = (d: Duration): Duration => ({ value: d.value, dots: d.dots ? 0 : 1 });
export const triplet = (d: Duration): Duration =>
  d.tuplet ? { value: d.value, dots: 0 } : { value: d.value, dots: 0, tuplet: 3 };

export const TECH_KEYS: [string, Technique, string][] = [
  ['h', 'hammer', 'Hammer-on or pull-off'],
  ['s', 'slide', 'Slide to next note'],
  ['b', 'bend', 'Bend up a whole step'],
  ['v', 'vibrato', 'Vibrato'],
  ['p', 'palmMute', 'Palm mute'],
  ['l', 'letRing', 'Let ring'],
  ['x', 'dead', 'Muted note'],
];

const TWO_DIGIT_MS = 900;
let last = { digit: 0, at: 0, where: '' };

export function handleKey(
  e: KeyboardEvent,
  a: KeyActions,
  now: { cursor: { part: number; bar: number; beat: number; string: number } },
): void {
  const el = e.target as HTMLElement;
  if (el.closest?.('input:not([type=range]):not([type=checkbox]), select, textarea, dialog'))
    return;
  const k = e.key;
  const done = (f: () => void) => {
    e.preventDefault();
    f();
  };
  if (e.ctrlKey || e.metaKey) {
    const low = k.toLowerCase();
    if (low === 'z') return done(e.shiftKey ? a.redo : a.undo);
    if (low === 'y') return done(a.redo);
    if (low === 'c' && !window.getSelection()?.toString()) return done(a.copyBar);
    if (low === 'v') return done(a.pasteBar);
    if (k === 'Delete' || k === 'Backspace') return done(a.deleteBar);
    return;
  }
  if (e.altKey) {
    if (k === 'ArrowUp') return done(() => a.toString(-1));
    if (k === 'ArrowDown') return done(() => a.toString(1));
    if (k === 'ArrowLeft') return done(() => a.inTime(-1));
    if (k === 'ArrowRight') return done(() => a.inTime(1));
    return;
  }
  // Buttons and sliders keep their own space, enter and arrow behavior.
  const control = el.closest?.('button, a, input, summary');
  if (control && (k === ' ' || k === 'Enter' || (el.tagName === 'INPUT' && k.startsWith('Arrow'))))
    return;
  if (/^[0-9]$/.test(k)) {
    const where = Object.values(now.cursor).join('-');
    const digit = Number(k);
    const joined = last.digit * 10 + digit;
    const two =
      last.where === where &&
      e.timeStamp - last.at < TWO_DIGIT_MS &&
      last.digit > 0 &&
      joined <= 24;
    last = { digit: two ? 0 : digit, at: e.timeStamp, where };
    return done(() => a.fret(two ? joined : digit));
  }
  const map: Record<string, () => void> = {
    ' ': a.playPause,
    ArrowLeft: a.left,
    ArrowRight: a.right,
    ArrowUp: a.up,
    ArrowDown: a.down,
    Home: a.firstBeat,
    Delete: a.remove,
    Backspace: a.remove,
    '-': () => a.duration(longer),
    '=': () => a.duration(shorter),
    '+': () => a.duration(shorter),
    '.': () => a.duration(dot),
    u: () => a.duration(triplet),
    '/': a.split,
    t: a.tie,
    i: a.insertBar,
    n: a.nextUnsure,
    N: a.prevUnsure,
    Enter: a.confirm,
    a: a.hear,
    g: () => a.otherGuitar(false),
    G: () => a.otherGuitar(true),
  };
  const f = map[k];
  if (f) return done(f);
  const tech = TECH_KEYS.find(([key]) => key === k.toLowerCase());
  if (tech) done(() => a.technique(tech[1]));
}
