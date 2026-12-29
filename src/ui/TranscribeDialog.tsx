import { useEffect, useRef, useState } from 'react';
import { TUNINGS } from '../domain/tuning';
import { library } from '../library/db';
import { tempoCandidates } from '../transcribe/beats';
import { decodeAudio, mixPair, transcribe } from '../transcribe/client';
import { stereoWidthDb } from '../transcribe/focus';
import { leanShare } from '../transcribe/stereo';
import { layoutDraft } from '../transcribe/layout';
import { guessTuning } from '../transcribe/tuning-guess';
import type { DraftSettings, Focus } from '../transcribe/types';
import { useToast } from './toast';
import { message, titleFromFile } from './util';

type GuitarChoice = 'auto' | 'one' | 'two';
type FocusChoice = Focus | 'auto';

/** Wider than this and the guitars are usually spread away from the bass and vocal. */
const WIDE_DB = -12;
/** Two guitars panned apart leave at least this share of notes leaning to one side. */
const TWO_GUITARS_LEAN = 0.35;

export function TranscribeDialog(props: {
  files: File[];
  onClose: () => void;
  onDone: (ids: string[]) => void;
}) {
  const { files, onClose, onDone } = props;
  const [tuning, setTuning] = useState('auto');
  const [capo, setCapo] = useState(0);
  const [focus, setFocus] = useState<FocusChoice>('auto');
  const [guitars, setGuitars] = useState<GuitarChoice>('auto');
  const [pair, setPair] = useState(false);
  const [step, setStep] = useState<{ index: number; text: string; fraction: number } | null>(null);
  const abort = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const toast = useToast();

  useEffect(() => {
    const d = dialog.current!;
    if (!d.open) d.showModal();
    return () => abort.current?.abort();
  }, []);

  const start = async () => {
    const ctl = new AbortController();
    abort.current = ctl;
    const ids: string[] = [];
    const failed: string[] = [];
    const songs = pair ? [files] : files.map((f) => [f]);
    for (const [index, [file, second]] of songs.entries()) {
      try {
        ids.push(await makeTab(file!, second, index, ctl.signal));
      } catch (e) {
        if (ctl.signal.aborted) return;
        failed.push(`${file!.name}: ${message(e)}`);
      }
    }
    if (failed.length) toast({ text: failed.join(' '), bad: true });
    onDone(ids);
  };

  const makeTab = async (
    file: File,
    second: File | undefined,
    index: number,
    signal: AbortSignal,
  ): Promise<string> => {
    setStep({ index, text: 'Reading the recording', fraction: 0 });
    const channels = await decodeAudio(file);
    const other = second && (await decodeAudio(second));
    const wide = channels.length > 1 && stereoWidthDb(channels[0]!, channels[1]!) > WIDE_DB;
    const splitting =
      !other && channels.length > 1 && (guitars === 'two' || (guitars === 'auto' && wide));
    let used: Focus = focus === 'auto' ? (wide ? 'sides' : 'mix') : focus;
    if (splitting) used = 'split';
    const listen = (f: Focus) =>
      transcribe(
        channels,
        f,
        (fraction) => setStep({ index, text: 'Listening for notes', fraction }),
        signal,
        other,
      );
    let hearing = await listen(used);
    let two = !!other || guitars === 'two';
    if (splitting && guitars === 'auto') {
      two = leanShare(hearing.notes) >= TWO_GUITARS_LEAN;
      // One guitar after all, so listen the usual way.
      if (!two) hearing = await listen(focus === 'auto' ? 'mix' : focus);
    }
    if (signal.aborted) throw new DOMException('Cancelled', 'AbortError');
    if (guitars === 'two' && !other && leanShare(hearing.notes) < 0.1)
      toast({
        text: 'The guitars could not be told apart in this recording. Everything is on Guitar 1. Press G to move a note to Guitar 2.',
      });

    const tempos = tempoCandidates(hearing.envelope, hearing.envelopeRate);
    const preset =
      tuning === 'auto' ? guessTuning(hearing.notes).preset : TUNINGS.find((t) => t.id === tuning)!;
    const part = { tuning: preset.pitches, capo };
    const draft: DraftSettings = {
      tempoBpm: tempos[0]!,
      timeSig: [4, 4],
      beatShift: 0,
      grid: 'sixteenth',
      sensitivity: 0.5,
      parts: two ? [part, part] : [part],
      center: two && !other && leanShare(hearing.notes) < 0.1 ? 'first' : 'out',
      swap: false,
    };
    const { song, sync } = layoutDraft(hearing, draft, {
      title: titleFromFile(file.name),
      artist: '',
    });
    const blob = second ? await mixPair(file, second) : file;
    const rec = await library.create(
      { score: song, recordingSync: sync, videoSync: [], draft },
      { audio: { name: file.name, blob }, hearing: { hearing, tempos } },
    );
    return rec.id;
  };

  const cancel = () => {
    abort.current?.abort();
    onClose();
  };

  const many = files.length > 1;
  return (
    <dialog
      ref={dialog}
      className="modal"
      aria-labelledby="transcribe-title"
      onCancel={(e) => {
        e.preventDefault();
        cancel();
      }}
    >
      <div className="modal-body">
        <h2 id="transcribe-title">
          {many && !pair ? `Tab ${files.length} songs` : `Tab “${titleFromFile(files[0]!.name)}”`}
        </h2>
        {step ? (
          <>
            <p aria-live="polite">
              {step.text}
              {many && !pair && ` (song ${step.index + 1} of ${files.length})`}
            </p>
            <progress max={1} value={step.fraction} aria-label="Progress" />
            <button type="button" onClick={cancel}>
              Cancel
            </button>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void start();
            }}
          >
            {files.length === 2 && (
              <label className="field">
                These two files are
                <select
                  value={pair ? 'pair' : 'songs'}
                  onChange={(e) => setPair(e.target.value === 'pair')}
                >
                  <option value="songs">Two different songs</option>
                  <option value="pair">Two guitars from the same song, starting together</option>
                </select>
              </label>
            )}
            {pair ? (
              <p className="hint">
                Guitar 1 is {files[0]!.name}. Guitar 2 is {files[1]!.name}. You can swap them later.
              </p>
            ) : (
              <label className="field">
                Guitars
                <select
                  value={guitars}
                  onChange={(e) => setGuitars(e.target.value as GuitarChoice)}
                >
                  <option value="auto">Choose for me</option>
                  <option value="one">One guitar</option>
                  <option value="two">Two guitars, split by left and right</option>
                </select>
              </label>
            )}
            <label className="field">
              Tuning
              <select value={tuning} onChange={(e) => setTuning(e.target.value)}>
                <option value="auto">Work it out from the recording</option>
                {TUNINGS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Capo
              <select value={capo} onChange={(e) => setCapo(Number(e.target.value))}>
                <option value={0}>None</option>
                {Array.from({ length: 9 }, (_, i) => (
                  <option key={i} value={i + 1}>
                    Fret {i + 1}
                  </option>
                ))}
              </select>
            </label>
            {!pair && guitars !== 'two' && (
              <label className="field">
                Listen to
                <select value={focus} onChange={(e) => setFocus(e.target.value as FocusChoice)}>
                  <option value="auto">Choose for me</option>
                  <option value="mix">The whole recording</option>
                  <option value="sides">
                    The sides only (cuts centered bass, drums and vocal)
                  </option>
                  <option value="left">The left channel only</option>
                  <option value="right">The right channel only</option>
                </select>
              </label>
            )}
            <p className="hint">
              You get a first draft, not a finished tab. One acoustic guitar works better than a
              full band. You can change the tuning and capo later.
            </p>
            <div className="row">
              <button type="submit" className="primary">
                {many && !pair ? 'Make the tabs' : 'Make the tab'}
              </button>
              <button type="button" onClick={cancel}>
                Cancel
              </button>
            </div>
          </form>
        )}
      </div>
    </dialog>
  );
}
