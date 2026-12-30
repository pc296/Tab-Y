/** Drives the production build in Chromium. Run `npm run build` first. */
import { mkdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import assert from 'node:assert/strict';
import { chromium, type Page } from 'playwright-core';
import { arpeggioSong, renderPlucks, twoGuitars } from '../tests/synth';

const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
};
const BASE = '/Tab-y/';
const server = createServer((q, r) => {
  const path = decodeURIComponent(new URL(q.url!, 'http://x').pathname);
  let f = path.startsWith(BASE) ? join('dist', path.slice(BASE.length)) : '';
  if (f && existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
  if (!f || !existsSync(f)) return void r.writeHead(404).end();
  r.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'application/octet-stream' }).end(
    readFileSync(f),
  );
});
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${(server.address() as { port: number }).port}${BASE}`;

function wav(channels: Float32Array[], rate = 22050): Buffer {
  const k = channels.length;
  const size = channels[0]!.length * k * 2;
  const b = Buffer.alloc(44 + size);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + size, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(k, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * k * 2, 28);
  b.writeUInt16LE(k * 2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(size, 40);
  channels.forEach((x, c) =>
    x.forEach((v, i) =>
      b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + (i * k + c) * 2),
    ),
  );
  return b;
}

let executablePath = process.env.CHROME_PATH;
let args = ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'];
if (!executablePath) {
  const sp = (await import('@sparticuz/chromium')).default;
  executablePath = await sp.executablePath();
  args = [...sp.args, ...args];
}
const browser = await chromium.launch({ executablePath, args, headless: true });
const ctx = await browser.newContext({
  viewport: { width: 1360, height: 820 },
  acceptDownloads: true,
});
const page = await ctx.newPage();
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(`console ${m.text()}`));
page.on('response', (r) => r.status() >= 400 && errors.push(`${r.status()} ${r.url()}`));

const SHOTS = process.env.SHOTS;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const shot = async (n: string) => {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png` });
};
let failed = 0;
const only = process.env.ONLY;
async function step(name: string, f: (p: Page) => Promise<void>) {
  if (only && !name.includes(only) && !name.startsWith('*')) return;
  try {
    await f(page);
    console.log('ok  ', name);
  } catch (e) {
    failed++;
    // Shown on the summary page of a GitHub run.
    if (process.env.GITHUB_ACTIONS)
      console.log(
        `::error title=Browser check failed::${name}: ${String(e).split('\n').slice(0, 4).join(' ')}`,
      );
    console.log(
      'FAIL',
      name,
      '\n     ',
      e instanceof Error ? e.message.split('\n').slice(0, 12).join('\n      ') : e,
    );
    await shot(`fail-${failed}`);
  }
}
const note = () => page.getByTestId('note').innerText();
const time = () => page.getByTestId('time').innerText();
/** Do something that redraws the sheet, and wait until drawing has finished. */
const redraw = async (act: () => Promise<unknown>) => {
  const draws = async () => Number((await page.locator('.host').getAttribute('data-draws')) ?? 0);
  const before = await draws();
  await act();
  await page.waitForFunction(
    (n) => Number(document.querySelector<HTMLElement>('.host')!.dataset.draws ?? 0) > n,
    before,
  );
  // One change can draw more than once.
  for (let last = -1; last !== (await draws());) {
    last = await draws();
    await page.waitForTimeout(250);
  }
};
const btn = (name: string | RegExp, exact = true) => page.getByRole('button', { name, exact });
const tab = (name: string) => page.getByRole('tab', { name });

await step('* opens an empty library', async () => {
  await page.goto(url);
  await page.getByText('Your library is empty').waitFor();
  await shot('library-empty');
});

await step('blank tab: edit, undo, save, reload', async () => {
  await btn('Start a blank tab').click();
  await page.getByTestId('cursor').waitFor();
  await btn('Quarter').click();
  await page.keyboard.press('1');
  await page.keyboard.press('2');
  assert.match(await note(), /Fret 12, E5/);
  await page.keyboard.press('Alt+ArrowDown');
  assert.match(await note(), /Fret 17, E5/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('3');
  assert.match(await note(), /Fret 3, Bb3|Fret 3/);
  await page.keyboard.press('Control+z');
  assert.match(await note(), /No note/);
  await page.keyboard.press('Control+y');
  assert.match(await note(), /Fret 3/);
  await page.getByText('Saved', { exact: true }).waitFor();
  await page.reload();
  await page.getByTestId('cursor').waitFor();
  await page.keyboard.press('ArrowDown');
  assert.match(await note(), /Fret 17, E5/);
});

await step('click places the cursor on the string under the mouse', async () => {
  const before = (await page.getByTestId('cursor').boundingBox())!;
  await page.mouse.click(
    before.x + before.width / 2,
    before.y + before.height / 2 + before.height * 2.42,
  );
  assert.match(await page.getByRole('heading', { name: /string/ }).innerText(), /Bar 1, string 5/);
});

await step('tab sound plays, moves and pauses', async () => {
  await page.locator('.play:enabled').waitFor();
  await btn('Play').click();
  await page.waitForFunction(
    () => /0:0[2-9]/.test(document.querySelector('[data-testid=time] span')!.textContent!),
    null,
    { timeout: 15000 },
  );
  await btn('Pause').click();
  await btn('Play').waitFor();
});

await step('* recording becomes a tab', async () => {
  await page.goto(url);
  const audio = wav([renderPlucks(arpeggioSong(), 20.4)]);
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'Test_song(1).wav', mimeType: 'audio/wav', buffer: audio });
  await page.getByRole('heading', { name: 'Tab “Test song”' }).waitFor();
  await shot('dialog');
  await btn('Make the tab').click();
  await page.getByTestId('cursor').waitFor({ timeout: 90000 });
  await page.waitForTimeout(1200);
  await shot('transcribed');
  await tab('Details').click();
  assert.match(await page.locator('.panel').innerText(), /sounds like Standard/);
  await shot('details');
});

await step('recording plays with the cursor following', async () => {
  await btn('Recording').click();
  await btn('Play').click();
  await page.waitForFunction(
    () => /Bar [2-9]/.test(document.querySelector('[data-testid=time]')!.textContent!),
    null,
    { timeout: 20000 },
  );
  const t = await time();
  await shot('recording');
  await page.locator('.transport select').first().selectOption('0.5');
  await btn('Pause').click();
  console.log('      at', t.replace('\n', ', '));
});

await step('cursor is on the right bar for the recording time', async () => {
  // Bar length is 2.4 s at 100 BPM and the music starts at 0.4 s.
  await page.locator('.transport select').first().selectOption('1');
  await btn('Stop').click();
  await btn('Play').click();
  await page.waitForTimeout(6500);
  await btn('Pause').click();
  const [bar, sec] = [
    (await time()).match(/Bar (\d+)/)![1],
    (await time()).match(/0:(\d+) of/)![1],
  ].map(Number) as [number, number];
  const want = Math.floor((sec + 0.5 - 0.4) / 2.4) + 1;
  assert.ok(Math.abs(bar - want) <= 1, `bar ${bar} at ${sec}s, expected about ${want}`);
});

await step('loop repeats the chosen bars', async () => {
  await btn('Tab').click();
  await page.locator('.loop input[type=checkbox]').check();
  await page.getByLabel('Loop from bar').fill('2');
  await page.getByLabel('Loop to bar').fill('2');
  await btn('Play').click();
  await page.waitForTimeout(3600);
  assert.match(await time(), /Bar 2/);
  await btn('Pause').click();
  await page.locator('.loop input[type=checkbox]').uncheck();
});

await step('rhythm controls lay out the tab again and undo', async () => {
  await tab('Rhythm').click();
  await btn('3/4').click();
  assert.equal(await btn('3/4').getAttribute('aria-pressed'), 'true');
  await btn('Undo').click();
  assert.equal(await btn('4/4').getAttribute('aria-pressed'), 'true');
  await shot('rhythm');
});

await step('retune keeps the sound', async () => {
  await tab('Details').click();
  await page.getByRole('combobox', { name: 'Tuning' }).selectOption('eb');
  await btn('Change and keep the sound').click();
  await page.waitForTimeout(500);
  await shot('eflat');
  await btn('Undo').click();
});

await step('unsure notes can be stepped through and confirmed', async () => {
  await tab('Edit').click();
  await shot('edit');
  const head = page.locator('.check h2');
  if (!(await head.count())) return;
  const n = parseInt(await head.innerText());
  await btn('Next').click();
  await btn('It’s right').click();
  const m = (await head.count()) ? parseInt(await head.innerText()) : 0;
  assert.ok(m < n, `${n} then ${m}`);
});

await step('exports open again', async () => {
  const exp = page.getByLabel('Export or print');
  for (const [k, ext] of [
    ['gp', '.gp'],
    ['txt', '.txt'],
    ['json', '.json'],
  ] as const) {
    const [d] = await Promise.all([page.waitForEvent('download'), exp.selectOption(k)]);
    assert.ok(d.suggestedFilename().endsWith(ext));
    if (k === 'gp') await d.saveAs('/tmp/tab-y-e2e.gp');
    if (k === 'json') await d.saveAs('/tmp/tab-y-e2e.json');
  }
  await page.goto(url);
  const input = page.locator('input[type=file]').first();
  await input.setInputFiles('/tmp/tab-y-e2e.gp');
  await page.getByTestId('cursor').waitFor();
  await page.goto(url);
  await input.setInputFiles('/tmp/tab-y-e2e.json');
  await page.getByText('Added 1 tab from the backup.').waitFor();
  await page.waitForTimeout(300);
  await shot('library');
});

await step('delete and undo delete', async () => {
  const n = await page.locator('.songs li').count();
  await page
    .getByRole('button', { name: /^Delete/ })
    .first()
    .click();
  await page.waitForFunction((k) => document.querySelectorAll('.songs li').length === k, n - 1);
  await btn('Undo').click();
  await page.waitForFunction((k) => document.querySelectorAll('.songs li').length === k, n);
});

const wide = twoGuitars(0.6);
const add = async (files: { name: string; data: Float32Array[] }[]) => {
  await page.goto(url);
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles(
      files.map((f) => ({ name: f.name, mimeType: 'audio/wav', buffer: wav(f.data) })),
    );
};
const heading = () =>
  page
    .locator('.panel h2')
    .filter({ hasText: /string/ })
    .innerText();
const notesShown = async (guitar: string) => {
  await tab('Guitars').click();
  await redraw(() => btn(guitar).click());
  const n = await page.locator('.at-surface text').count();
  await redraw(() => btn('Both').click());
  return n;
};

await step('* a wide recording becomes two guitars', async () => {
  await add([{ name: 'Duet.wav', data: [wide.l, wide.r] }]);
  await btn('Make the tab').click();
  await page.getByTestId('cursor').waitFor({ timeout: 120000 });
  await tab('Guitars').click();
  await btn('Guitar 2').waitFor();
  await page.waitForTimeout(800);
  await shot('two-guitars');
  assert.ok((await notesShown('Guitar 2')) > 10, 'Guitar 2 is empty');
});

await step('the cursor crosses between guitars', async () => {
  await redraw(() => btn('Guitar 1').click());
  await redraw(() => btn('Both').click());
  await tab('Edit').click();
  await page.keyboard.press('Home');
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
  assert.match(await heading(), /Guitar 2, bar \d+, string 1/);
  const low = (await page.getByTestId('cursor').boundingBox())!;
  await page.keyboard.press('ArrowUp');
  assert.match(await heading(), /Guitar 1, bar \d+, string 6/);
  const high = (await page.getByTestId('cursor').boundingBox())!;
  assert.ok(low.y > high.y, 'Guitar 2 should be drawn below Guitar 1');
  await page.mouse.click(low.x + low.width / 2, low.y + low.height / 2);
  assert.match(await heading(), /Guitar 2, bar \d+, string 1/);
});

await step('G sends a note across and undo brings it back', async () => {
  await tab('Edit').click();
  await page.keyboard.press('Home');
  await page.keyboard.press('7');
  const there = await heading();
  await page.keyboard.press('g');
  assert.match(await note(), /No note/);
  await btn('Undo').click();
  assert.equal(await heading(), there);
  assert.match(await note(), /Fret 7/);
  await btn('Undo').click();
});

await step('mute, solo and playing both', async () => {
  await tab('Guitars').click();
  await btn('Tab').click();
  await btn('Solo').first().click();
  assert.equal(await btn('Mute').nth(1).getAttribute('aria-pressed'), 'true');
  await btn('Play').click();
  await page.waitForTimeout(1500);
  await btn('Pause').click();
  await btn('Solo').first().click();
  assert.equal(await btn('Mute').nth(1).getAttribute('aria-pressed'), 'false');
});

await step('a range of bars moves across', async () => {
  const before = await notesShown('Guitar 2');
  await page.getByLabel('Move from bar').fill('1');
  await page.getByLabel('Move to bar').fill('2');
  await redraw(() => btn('Guitar 2 to Guitar 1').click());
  assert.ok((await notesShown('Guitar 2')) < before, 'nothing moved');
  await btn('Undo').click();
});

await step('each guitar has its own tuning', async () => {
  await tab('Edit').click();
  await page.keyboard.press('Home');
  for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown');
  await tab('Details').click();
  await page.getByRole('heading', { name: 'Tuning and capo for Guitar 2' }).waitFor();
  await page.getByRole('combobox', { name: 'Tuning' }).selectOption('dropd');
  await btn('Change and keep the sound').click();
  await page.getByText('Saved', { exact: true }).waitFor();
});

await step('two guitars survive reload and Guitar Pro', async () => {
  await page.reload();
  await page.getByTestId('cursor').waitFor();
  await tab('Guitars').click();
  await btn('Guitar 2').waitFor();
  const [d] = await Promise.all([
    page.waitForEvent('download'),
    page.getByLabel('Export or print').selectOption('gp'),
  ]);
  await d.saveAs('/tmp/tab-y-duet.gp');
  await page.goto(url);
  await page.locator('input[type=file]').first().setInputFiles('/tmp/tab-y-duet.gp');
  await page.getByLabel(/^Guitar 1/).check();
  await page.getByLabel(/^Guitar 2/).check();
  await shot('pick-tracks');
  await btn('Add to library').click();
  await page.getByTestId('cursor').waitFor();
  await tab('Guitars').click();
  await btn('Guitar 2').waitFor();
});

await step('a one-guitar tab can be split later', async () => {
  await add([{ name: 'Later.wav', data: [wide.l, wide.r] }]);
  await page.getByRole('combobox', { name: 'Guitars' }).selectOption('one');
  await btn('Make the tab').click();
  await page.getByTestId('cursor').waitFor({ timeout: 120000 });
  await tab('Guitars').click();
  await shot('split-offer');
  await btn('Split by left and right').click();
  await btn('Guitar 2').waitFor({ timeout: 120000 });
  await btn('Put everything on one guitar').click();
  await btn('Split by left and right').waitFor();
});

await step('a mono recording explains why it cannot split', async () => {
  await page.goto(url);
  await page.locator('.songs a').filter({ hasText: 'Test song' }).first().click();
  await page.getByTestId('cursor').waitFor();
  await tab('Guitars').click();
  // The first match may be a copy restored without its recording.
  if (await btn('Split by left and right').count()) {
    await btn('Split by left and right').click();
    await page.getByText('Both sides of this recording sound the same').waitFor();
  }
  await btn('Add an empty guitar').click();
  await btn('Guitar 2').waitFor();
  await btn('Undo').click();
});

await step('two files make two guitars', async () => {
  await add([
    { name: 'Rhythm.wav', data: [renderPlucks(wide.left, 11)] },
    { name: 'Lead.wav', data: [renderPlucks(wide.right, 11)] },
  ]);
  await page.getByLabel('These two files are').selectOption('pair');
  await btn('Make the tab').click();
  await page.getByTestId('cursor').waitFor({ timeout: 120000 });
  assert.ok((await notesShown('Guitar 2')) > 10, 'Guitar 2 is empty');
  await btn('Recording').click();
  await btn('Play').click();
  await page.waitForFunction(() =>
    /0:0[1-9]/.test(document.querySelector('[data-testid=time] span')!.textContent!),
  );
  await btn('Pause').click();
});

await step('bad files get a clear message', async () => {
  await page.goto(url);
  const input = page.locator('input[type=file]').first();
  await input.setInputFiles({
    name: 'x.gp5',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('junk'),
  });
  await page.getByText('x.gp5 is not an audio, Guitar Pro or MusicXML file').waitFor();
  await input.setInputFiles({
    name: 'bad.mp3',
    mimeType: 'audio/mpeg',
    buffer: Buffer.from('junk'),
  });
  await btn('Make the tab').click();
  await page.getByText('could not be read as audio').waitFor();
});

await step('YouTube (stand-in player) drives and follows the tab', async () => {
  await page.route('https://www.youtube.com/iframe_api', (r) =>
    r.fulfill({
      contentType: 'text/javascript',
      body: `
      window.YT = { Player: class {
        constructor(el, o) { this.o = o; this.t = 0; this.r = 1; window.__yt = this; el.textContent = 'video'; setTimeout(() => o.events.onReady(), 50); }
        playVideo() { if (this.on) return; this.on = performance.now(); this.o.events.onStateChange({ data: 1 }); }
        pauseVideo() { if (!this.on) return; this.t = this.getCurrentTime(); this.on = 0; this.o.events.onStateChange({ data: 2 }); }
        seekTo(s) { this.t = s; if (this.on) this.on = performance.now(); }
        getCurrentTime() { return this.t + (this.on ? (performance.now() - this.on) / 1000 * this.r : 0); }
        setPlaybackRate(r) { this.t = this.getCurrentTime(); if (this.on) this.on = performance.now(); this.r = r; }
        setVolume() {} getDuration() { return 60; } destroy() {}
      } }; window.onYouTubeIframeAPIReady();`,
    }),
  );
  await page.goto(url);
  await page.locator('.songs a').filter({ hasText: 'Test song' }).first().click();
  await page.getByTestId('cursor').waitFor();
  await tab('Sync').click();
  await page.getByLabel('Video link').fill('not a link');
  await btn('Add video').click();
  await page.getByText('That is not a YouTube video link').waitFor();
  await page.getByLabel('Video link').fill('https://youtu.be/dQw4w9WgXcQ?t=4');
  await btn('Add video').click();
  await page.waitForFunction(() => '__yt' in window);
  await page.waitForTimeout(300);
  const yt = (js: string) => page.evaluate(js);
  // Marks: bar 1 at 5 s, bar 3 at 9 s, so bars last 2 s.
  await yt('__yt.playVideo()');
  await yt('__yt.pauseVideo()');
  await yt('__yt.seekTo(5)');
  await btn(/^Bar 1 starts now/).click();
  await page.getByLabel('Next bar to mark').fill('3');
  await yt('__yt.seekTo(9)');
  await btn(/^Bar 3 starts now/).click();
  await yt('__yt.seekTo(7.3)');
  // Pressing play inside the video moves the tab.
  await yt('__yt.playVideo()');
  await btn('Pause').waitFor();
  await page.waitForTimeout(300);
  assert.match(await time(), /Bar 2/);
  await shot('video');
  assert.ok(Math.abs(Number(await yt('__yt.getCurrentTime()')) - 7.6) < 0.5, 'the video was moved');
  // Pausing in Tab-y pauses the video.
  await btn('Pause').click();
  await page.waitForTimeout(200);
  assert.equal(await yt('!!__yt.on'), false);
  // Choosing a bar moves the video.
  await page.getByText('2 marks').click();
  await btn('Bar 3').click();
  await page.waitForTimeout(200);
  const at = Number(await yt('__yt.getCurrentTime()'));
  assert.ok(Math.abs(at - 9) < 0.2, `video at ${at}`);
});

await step('fits a phone', async () => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.waitForTimeout(500);
  await shot('phone-tab');
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok((await over()) <= 1, `tab page is ${await over()}px too wide`);
  await page.goto(url);
  await page.locator('.songs li').first().waitFor();
  await shot('phone-library');
  assert.ok((await over()) <= 1, `library is ${await over()}px too wide`);
});

const real = errors.filter((e) => !/AudioContext was not allowed/.test(e));
if (real.length) {
  failed++;
  console.log('FAIL browser errors\n ', [...new Set(real)].slice(0, 12).join('\n  '));
}
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
