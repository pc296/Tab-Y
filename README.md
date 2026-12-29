# Tab-y

Turn a recording into a guitar tab you can play along with, fix and keep.

![A tab made from a recording](docs/screenshots/tab.png)

**Try it: https://pc296.github.io/Tab-Y/**

Tab-y runs entirely in your browser. Recordings are not uploaded, and there is no account.

## What it does

- **Makes a first draft from audio.** Drop in an MP3, M4A, WAV, FLAC or OGG file. Tab-y finds the notes, bars, strings and frets, and suggests a tuning.
- **Writes two guitars.** If they sit on different sides of the recording, each gets its own part. You can also use a separate file per guitar, or move notes across yourself. Mute or solo either one.
- **Plays the tab** with its own sound, your recording or a YouTube video. Slow it down, loop bars, add a click.
- **Lets you fix it** with the keyboard or mouse. Colored notes are ones it was unsure about.
- **Lines up with YouTube.** Paste a link and mark where bars start.
- **Keeps a library** with search, earlier versions and backups.
- **Opens** Guitar Pro and MusicXML. **Exports** Guitar Pro, text tab and PDF (through Print).

## What to expect

Transcription is a draft. One clean guitar works best. Singing, bass and drums cause wrong notes, and fast strumming loses some chord notes. Bends, slides and other techniques are not detected. On generated test audio with known answers, average note accuracy (F1) is 0.79. No accuracy figure exists yet for real recordings.

Two guitars can only be split automatically when they are panned apart. In mono recordings, or when both guitars sit in the middle, everything lands on Guitar 1.

![Two guitars from one recording](docs/screenshots/two-guitars.png)

Tabs are saved in one browser on one computer. Clearing site data removes them, so use "Back up library".

YouTube is for playback only. Tab-y does not download, copy or analyze video audio. Only transcribe and share music you have the right to use.

## Run it yourself

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm run dev
```

## Publish it

Push to `main` on GitHub. In the repository, open Settings, then Pages, and set Source to "GitHub Actions". The included workflow tests, builds and publishes on every push.

## Work on it

Start with [GOVERNANCE.md](GOVERNANCE.md).

| Command | Does |
|---|---|
| `npm test` | Unit and integration tests |
| `npm run build` | Type check and production build |
| `npm run test:e2e` | Drives the build in Chromium |
| `npm run lint` | Lint and format check |
| `npm run bench:synthetic` | Accuracy on generated audio |
| `npm run bench:split` | Accuracy of the two-guitar split on generated audio |
| `npm run bench -- <folder>` | Runs the pipeline on your own songs (needs ffmpeg) |

MIT license. See [THIRD_PARTY.md](THIRD_PARTY.md) for the software it builds on.
