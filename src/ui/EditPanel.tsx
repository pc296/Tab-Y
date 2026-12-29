import {
  durationTicks,
  noteAt,
  notePitch,
  type DurationValue,
  type Position,
  type TabScore,
} from '../domain/score';
import { pitchName } from '../domain/tuning';
import { dot, TECH_KEYS, triplet, type KeyActions } from './keys';

const LENGTHS: [DurationValue, string][] = [
  [1, 'Whole'],
  [2, 'Half'],
  [4, 'Quarter'],
  [8, '8th'],
  [16, '16th'],
  [32, '32nd'],
];

const KEYS: [string, string][] = [
  ['Arrows', 'Move the cursor'],
  ['0 to 24', 'Set the fret'],
  ['Space', 'Play or pause'],
  ['Alt + arrows', 'Move the note'],
  ['- and +', 'Longer or shorter'],
  ['.  U  /', 'Dotted, triplet, split'],
  ['N, Enter', 'Next unsure note, mark right'],
  ['G, Shift + G', 'Note or beat to other guitar'],
  ['Ctrl + Z, Y', 'Undo, redo'],
];

export function EditPanel(props: {
  score: TabScore;
  /** Name of the guitar being edited, when there are two. */
  guitar: string | null;
  cursor: Position;
  actions: KeyActions;
  unsure: number;
}) {
  const { score, cursor, actions: a, unsure } = props;
  const beat = score.bars[cursor.bar]?.beats[cursor.beat];
  const note = noteAt(score, cursor);
  return (
    <>
      {unsure > 0 && (
        <section className="check">
          <h2>
            {unsure} {unsure === 1 ? 'note' : 'notes'} to check
          </h2>
          <p>Colored notes are ones Tab-y was unsure about.</p>
          <div className="row">
            <button type="button" onClick={a.nextUnsure} title="Next unsure note (N)">
              Next
            </button>
            <button type="button" onClick={a.hear} title="Hear this beat (A)">
              Hear it
            </button>
            <button
              type="button"
              onClick={a.confirm}
              title="Mark this beat right and go on (Enter)"
            >
              It’s right
            </button>
          </div>
        </section>
      )}
      <section>
        <h2>
          {props.guitar && `${props.guitar}, `}
          {props.guitar ? 'bar' : 'Bar'} {cursor.bar + 1}, string {cursor.string}
        </h2>
        <p data-testid="note">
          {note
            ? `Fret ${note.fret}, ${pitchName(notePitch(score, note))}${note.tie ? ', held' : ''}`
            : 'No note. Type a fret number to add one.'}
        </p>
        <div className="row">
          <button
            type="button"
            disabled={!note}
            onClick={() => a.toString(-1)}
            title="Same pitch, string above (Alt+Up)"
          >
            String up
          </button>
          <button
            type="button"
            disabled={!note}
            onClick={() => a.toString(1)}
            title="Same pitch, string below (Alt+Down)"
          >
            String down
          </button>
          <button
            type="button"
            disabled={!note}
            onClick={() => a.inTime(-1)}
            title="Move to the beat before (Alt+Left)"
          >
            Earlier
          </button>
          <button
            type="button"
            disabled={!note}
            onClick={() => a.inTime(1)}
            title="Move to the beat after (Alt+Right)"
          >
            Later
          </button>
          <button
            type="button"
            disabled={!note}
            onClick={a.remove}
            title="Delete the note (Delete)"
          >
            Delete
          </button>
          {props.guitar && (
            <button
              type="button"
              disabled={!note}
              onClick={() => a.otherGuitar(false)}
              title="Send to the other guitar (G)"
            >
              Other guitar
            </button>
          )}
        </div>
      </section>
      <section>
        <h2>Length</h2>
        <div className="grid3">
          {LENGTHS.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={beat?.value === value}
              onClick={() =>
                a.duration((d) => ({
                  value,
                  dots: d.dots,
                  ...(d.tuplet ? { tuplet: d.tuplet } : {}),
                }))
              }
            >
              {label}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={beat?.dots === 1}
            onClick={() => a.duration(dot)}
            title="Dotted (.)"
          >
            Dotted
          </button>
          <button
            type="button"
            aria-pressed={beat?.tuplet === 3}
            onClick={() => a.duration(triplet)}
            title="Triplet (U)"
          >
            Triplet
          </button>
          <button
            type="button"
            disabled={!beat || durationTicks(beat) <= 120}
            onClick={a.split}
            title="Make room for another note (/)"
          >
            Split
          </button>
        </div>
      </section>
      <section>
        <h2>How it’s played</h2>
        <div className="grid2">
          <button
            type="button"
            aria-pressed={!!note?.tie}
            onClick={a.tie}
            title="Hold the note before (T)"
          >
            Hold from before
          </button>
          {TECH_KEYS.map(([key, tech, label]) => (
            <button
              key={tech}
              type="button"
              disabled={!note}
              aria-pressed={!!note?.tech?.includes(tech)}
              onClick={() => a.technique(tech)}
              title={`${label} (${key.toUpperCase()})`}
            >
              {label}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h2>Bars</h2>
        <div className="row">
          <button type="button" onClick={a.insertBar} title="Add a bar after this one (I)">
            Add
          </button>
          <button type="button" onClick={a.copyBar} title="Copy this bar (Ctrl+C)">
            Copy
          </button>
          <button
            type="button"
            onClick={a.pasteBar}
            title="Replace this bar with the copied one (Ctrl+V)"
          >
            Paste
          </button>
          <button type="button" onClick={a.deleteBar} title="Delete this bar (Ctrl+Delete)">
            Delete bar
          </button>
        </div>
      </section>
      <details>
        <summary>Keyboard</summary>
        <dl className="keys">
          {KEYS.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </details>
    </>
  );
}
