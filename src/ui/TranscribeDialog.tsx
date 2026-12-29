import { useEffect, useRef, useState } from 'react';
import { TUNINGS } from '../domain/tuning';
import { library } from '../library/db';
import { tempoCandidates } from '../transcribe/beats';
import { decodeAudio, transcribe } from '../transcribe/client';
import { stereoWidthDb } from '../transcribe/focus';
import { layoutDraft } from '../transcribe/layout';
import { guessTuning } from '../transcribe/tuning-guess';
import type { DraftSettings, Focus } from '../transcribe/types';
import { useToast } from './toast';
import { message, titleFromFile } from './util';

type FocusChoice = Focus | 'auto';

/** Wider than this and the guitars are usually spread away from the bass and vocal. */
const WIDE_DB = -12;

export function TranscribeDialog(props: {
  files: File[];
  onClose: () => void;
  onDone: (ids: string[]) => void;
}) {
  const { files, onClose, onDone } = props;
  const [tuning, setTuning] = useState('auto');
  const [capo, setCapo] = useState(0);
  const [focus, setFocus] = useState<FocusChoice>('auto');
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
    for (const [index, file] of files.entries()) {
      try {
        setStep({ index, text: 'Reading the recording', fraction: 0 });
        const channels = await decodeAudio(file);
        const wide = channels.length > 1 && stereoWidthDb(channels[0]!, channels[1]!) > WIDE_DB;
        const used: Focus = focus === 'auto' ? (wide ? 'sides' : 'mix') : focus;
        const hearing = await transcribe(
          channels,
          used,
          (fraction) => setStep({ index, text: 'Listening for notes', fraction }),
          ctl.signal,
        );
        const tempos = tempoCandidates(hearing.envelope, hearing.envelopeRate);
        const preset =
          tuning === 'auto'
            ? guessTuning(hearing.notes).preset
            : TUNINGS.find((t) => t.id === tuning)!;
        const draft: DraftSettings = {
          tempoBpm: tempos[0]!,
          timeSig: [4, 4],
          beatShift: 0,
          grid: 'sixteenth',
          sensitivity: 0.5,
          tuning: preset.pitches,
          capo,
        };
        const { score, sync } = layoutDraft(hearing, draft, {
          title: titleFromFile(file.name),
          artist: '',
        });
        const rec = await library.create(
          { score, recordingSync: sync, videoSync: [], draft },
          { audio: { name: file.name, blob: file }, hearing: { hearing, tempos } },
        );
        ids.push(rec.id);
      } catch (e) {
        if (ctl.signal.aborted) return;
        failed.push(`${file.name}: ${message(e)}`);
      }
    }
    if (failed.length) toast({ text: failed.join(' '), bad: true });
    onDone(ids);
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
          {many ? `Tab ${files.length} songs` : `Tab “${titleFromFile(files[0]!.name)}”`}
        </h2>
        {step ? (
          <>
            <p aria-live="polite">
              {step.text}
              {many && ` (song ${step.index + 1} of ${files.length})`}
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
            <label className="field">
              Listen to
              <select value={focus} onChange={(e) => setFocus(e.target.value as FocusChoice)}>
                <option value="auto">Choose for me</option>
                <option value="mix">The whole recording</option>
                <option value="sides">The sides only (cuts centered bass, drums and vocal)</option>
                <option value="left">The left channel only</option>
                <option value="right">The right channel only</option>
              </select>
            </label>
            <p className="hint">
              You get a first draft, not a finished tab. One acoustic guitar works better than a
              full band. You can change the tuning and capo later.
            </p>
            <div className="row">
              <button type="submit" className="primary">
                {many ? 'Make the tabs' : 'Make the tab'}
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
