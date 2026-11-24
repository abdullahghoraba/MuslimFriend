import { test, expect, chromium } from '@playwright/test';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import ar from '../public/assets/i18n/ar.json';

// The real thing: al-Fatihah recited by Mahmoud Khalil Al-Husary (everyayah.com) is played into Chrome's fake microphone, and
// the offline Quran model (downloaded from Hugging Face, 36 MB) must follow it word by word, also with the noise of a
// room mixed in. Needs the network; slow.
// Kept outside test-results, which Playwright empties at the start of every run.
const WAV = join(tmpdir(), 'al-uns-billah-fatiha-husary.wav');
/** The same recitation with ayah 4 («مالك يوم الدين») left out: a skipped ayah to catch. */
const WAV_SKIP = join(tmpdir(), 'al-uns-billah-fatiha-husary-no4.wav');
/** The full recitation, quieter, through a phone-like band and with room noise at about 10 dB below the voice. */
const WAV_NOISY = join(tmpdir(), 'al-uns-billah-fatiha-husary-noisy.wav');
/**
 * Muhammad 22 read in Warsh (Ibrahim al-Dosary): «عَسِيتُمْ» where Hafs reads «عَسَيْتُمْ», a vowel the check must find.
 * (Al-Fatihah in Warsh differs from Hafs only by the madd of «مَـٰلِكِ», which the check no longer shows: a natural
 * madd "not made" is what the tajweed model most often hears wrongly in a reader's voice on a phone.)
 */
const WAV_WARSH = join(tmpdir(), 'al-uns-billah-47-22-warsh.wav');
/** The same recitation with two words cut out of the middle of their ayat: «رَبِّ» (ayah 2) and «غَيْرِ» (ayah 7). */
const WAV_WORDS = join(tmpdir(), 'al-uns-billah-fatiha-husary-no-words.wav');
/** Al-Baqarah 26-27 (Husary): long ayat read with no pause long enough to end a phrase, so they are cut for length. */
const WAV_LONG = join(tmpdir(), 'al-uns-billah-baqara-26-27-husary.wav');
const BASE = 'http://localhost:4321';

/**
 * Cuts stretches of [src] out (seconds; each cut at the quietest 100 ms near the given edge, between two words).
 * The words' times are the offline model's reading of Husary's al-Fatihah (rabbi at 9.9-10.3 s, ghayri at 45.4-45.9 s).
 */
function cutWords(src: string, dst: string, cuts: [number, number][]): void {
  const b = readFileSync(src);
  const rate = 48000;
  const n = (b.length - 44) / 2;
  const at = (i: number) => b.readInt16LE(44 + 2 * i);
  const quietest = (from: number, to: number) => {
    const W = rate / 10;
    let best = Math.round(from * rate);
    let least = Infinity;
    for (let i = Math.round(from * rate); i + W <= Math.round(to * rate); i += rate / 100) {
      let p = 0;
      for (let j = i; j < i + W; j += 4) p += at(j) * at(j);
      if (p < least) [least, best] = [p, i + W / 2];
    }
    return best;
  };
  const drop = cuts.map(([a, z]) => [quietest(a - 0.3, a + 0.05), quietest(z - 0.05, z + 0.25)] as const);
  const keep: Buffer[] = [];
  let from = 0;
  for (const [a, z] of drop) {
    keep.push(b.subarray(44 + 2 * from, 44 + 2 * a));
    from = z;
  }
  keep.push(b.subarray(44 + 2 * from, 44 + 2 * n));
  const data = Buffer.concat(keep);
  const head = Buffer.from(b.subarray(0, 44));
  head.writeUInt32LE(36 + data.length, 4);
  head.writeUInt32LE(data.length, 40);
  writeFileSync(dst, Buffer.concat([head, data]));
}

function makeNoisy(src: string, dst: string): void {
  if (existsSync(dst)) return;
  const b = readFileSync(src);
  const n = (b.length - 44) / 2;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = b.readInt16LE(44 + 2 * i) / 32768;
  let power = 0;
  for (const v of x) power += v * v;
  power /= n;
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const amp = Math.sqrt(power / 10);
  let brown = 0;
  let hp = 0;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    hp = 0.96 * (hp + x[i] - prev); // a small phone speaker / microphone: little bass
    prev = x[i];
    brown = 0.98 * brown + 0.2 * rnd();
    const hum = 0.3 * Math.sin((2 * Math.PI * 100 * i) / 48000);
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, 0.5 * (hp + amp * (0.7 * rnd() + 0.9 * brown + hum)))) * 0x7fff), 44 + 2 * i);
  }
  writeFileSync(dst, b);
}

/**
 * The recitation, then 4 s of quiet: Chrome's fake microphone plays its file again and again, and a reader stops after
 * the last ayah (with only the usual pause, the recitation would start again before the last phrase is read).
 */
function withQuietEnd(wav: string): string {
  const out = wav.replace(/\.wav$/, '-end.wav');
  const b = readFileSync(wav);
  const rate = b.readUInt32LE(24);
  const data = Buffer.concat([b.subarray(44), Buffer.alloc(2 * rate * 4)]);
  const head = Buffer.from(b.subarray(0, 44));
  head.writeUInt32LE(36 + data.length, 4);
  head.writeUInt32LE(data.length, 40);
  writeFileSync(out, Buffer.concat([head, data]));
  return out;
}

async function openTasmee(wav: string) {
  const browser = await chromium.launch({
    channel: 'chrome',
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${withQuietEnd(wav)}`],
  });
  const page = await browser.newPage({ locale: 'ar', viewport: { width: 412, height: 915 } });
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning' || m.text().includes('tasmee')) && console.log('console:', m.type(), m.text().slice(0, 300)));
  await page.goto(BASE + '/');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: ar.onboarding.next, exact: true }).click();
  await page.getByRole('button', { name: ar.onboarding.skip, exact: true }).click();
  // The old link: now the Hifz page's tasmee' tab.
  await page.goto(BASE + '/tasmee?sura=1&from=1&to=7');
  await expect(page).toHaveURL(/\/hifz\?.*tab=tasmee/);
  await page.locator('ion-segment-button[value=offline]').click();
  // A new browser profile: the model downloads again (the cache is per profile).
  await page.getByRole('button', { name: ar.tasmee.download }).click();
  await expect(page.getByText(ar.tasmee.offlineReady)).toBeVisible({ timeout: 300_000 });
  return { browser, page };
}

test.describe.configure({ mode: 'serial', timeout: 600_000 });

async function makeWav(path: string, ayat: number[], reciter = 'Husary_128kbps', sura = 1): Promise<void> {
  if (existsSync(path)) return;
  const parts: string[] = [];
  for (const aya of ayat) {
    const res = await fetch(`https://everyayah.com/data/${reciter}/${String(sura).padStart(3, '0')}${String(aya).padStart(3, '0')}.mp3`);
    expect(res.ok).toBe(true);
    parts.push(Buffer.from(await res.arrayBuffer()).toString('base64'));
  }
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage();
  await page.goto('about:blank');
  // Decode each ayah, put 1.2 s of silence between them, 48 kHz mono 16-bit WAV (what the fake device reads).
  const wav = await page.evaluate(async (b64s: string[]) => {
    const rate = 48000;
    const ctx = new OfflineAudioContext(1, rate, rate);
    const buffers = await Promise.all(b64s.map((b) => ctx.decodeAudioData(Uint8Array.from(atob(b), (c) => c.charCodeAt(0)).buffer)));
    const gap = Math.round(rate * 1.2);
    const total = buffers.reduce((n, x) => n + Math.round(x.duration * rate) + gap, gap);
    const off = new OfflineAudioContext(1, total, rate);
    let at = gap / rate;
    for (const x of buffers) {
      const src = off.createBufferSource();
      src.buffer = x;
      src.connect(off.destination);
      src.start(at);
      at += x.duration + gap / rate;
    }
    const pcm = (await off.startRendering()).getChannelData(0);
    const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
    const str = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
    str(0, 'RIFF'); out.setUint32(4, 36 + pcm.length * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true); out.setUint32(24, rate, true);
    out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true); str(36, 'data');
    out.setUint32(40, pcm.length * 2, true);
    pcm.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
    let s = '';
    const bytes = new Uint8Array(out.buffer);
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }, parts);
  writeFileSync(path, Buffer.from(wav, 'base64'));
  await browser.close();
}

test('prepares recitations of al-Fatihah as the microphone', async () => {
  await makeWav(WAV, [1, 2, 3, 4, 5, 6, 7]);
  await makeWav(WAV_SKIP, [1, 2, 3, 5, 6, 7]);
  makeNoisy(WAV, WAV_NOISY);
  await makeWav(WAV_WARSH, [22], 'warsh/warsh_ibrahim_aldosary_128kbps', 47);
  cutWords(WAV, WAV_WORDS, [[9.9, 10.27], [45.44, 45.92]]);
});

for (const [name, wav] of [['clean', WAV], ['noisy', WAV_NOISY]] as const) {
  test(`tasmee with the offline Quran AI follows al-Fatihah (${name}) and finds no mistakes`, async () => {
    const { browser, page } = await openTasmee(wav);
    await page.getByRole('button', { name: ar.tasmee.start }).click();
    // Live words while reciting, and the microphone meter.
    await expect(page.locator('.meter')).toBeVisible();
    // It finishes by itself when the last word is recited.
    await expect(page.locator('.summary .score')).toBeVisible({ timeout: 90_000 });
    await page.screenshot({ path: `test-results/tasmee-fatiha-${name}.png`, fullPage: true });
    const pct = Number((await page.locator('.summary .score').textContent())!.replace('%', ''));
    console.log('tasmee', name, 'score', pct);
    expect(pct).toBeGreaterThanOrEqual(95);
    await browser.close();
  });
}

test('tasmee stops at a skipped ayah and shows the right words', async () => {
  const { browser, page } = await openTasmee(WAV_SKIP);
  await page.locator('ion-toggle').filter({ hasText: ar.tasmee.stopOnMistake }).click(); // stop at a mistake
  await page.getByRole('button', { name: ar.tasmee.start }).click();
  const correction = page.locator('.correction');
  await expect(correction).toBeVisible({ timeout: 120_000 });
  await page.screenshot({ path: 'test-results/tasmee-correction.png', fullPage: true });
  // The whole skipped ayah: «مالك يوم الدين».
  const right = (await correction.locator('.right').innerText()).trim().split(/\s+/);
  expect(right).toHaveLength(3);
  expect(right[1]).toBe('يَوْمِ');
  await expect(page.locator('.controls')).toHaveCount(0);
  await browser.close();
});

test('a reader who forgot is shown the ayah, and it counts as forgotten', async () => {
  const { browser, page } = await openTasmee(WAV);
  await page.getByRole('button', { name: ar.tasmee.start }).click();
  // Stuck at the start: «نسيت» shows the first word of ayah 1, then the whole ayah.
  await page.getByRole('button', { name: ar.tasmee.forgot }).click();
  const card = page.locator('.forgot-card');
  await expect(card).toBeVisible();
  await expect(card.locator('.fc-where')).toContainText(ar.tasmee.forgot_start);
  expect((await card.locator('.fc-text').innerText()).trim().split(/\s+/)).toHaveLength(1);
  await card.getByRole('button', { name: ar.tasmee.forgotWholeAyah }).click();
  expect((await card.locator('.fc-text').innerText()).trim().split(/\s+/)).toHaveLength(4);
  await expect(card.getByRole('button', { name: ar.tasmee.forgotWholeAyah })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/tasmee-forgot-card.png' });
  // The words shown stay shown, marked as forgotten; the card goes once the reader has recited past them.
  await expect(page.locator('.recital .w.forgot')).toHaveCount(4);
  await expect(card).toHaveCount(0, { timeout: 60_000 });
  await expect(page.locator('.summary .score')).toBeVisible({ timeout: 90_000 });
  await page.screenshot({ path: 'test-results/tasmee-forgot-summary.png', fullPage: true });
  // One place to review (the ayah), its 4 words counted: 25 of al-Fatihah's 29 words.
  await expect(page.locator('.mistake small.forgot')).toHaveCount(1);
  const pct = Number((await page.locator('.summary .score').textContent())!.replace('%', ''));
  console.log('forgot: score', pct);
  expect(pct).toBeLessThanOrEqual(87);
  expect(pct).toBeGreaterThanOrEqual(80);
  // A tap on a forgotten word says so.
  await page.locator('.recital .w.forgot').first().click();
  await expect(page.locator('.word-sheet')).toContainText(ar.tasmee.wsForgot);
  await browser.close();
});

// The whole chain on the real tajweed server: microphone -> offline words -> phrases cut at the pauses -> the
// server -> the mistakes shown and counted.
for (const [name, wav, expectMistakes, range] of [
  ['Hafs (Husary), correct', WAV, false, ''],
  ['Warsh (al-Dosary), differs from Hafs', WAV_WARSH, true, '?sura=47&from=22&to=22'],
] as const) {
  test(`harakat and tajweed are checked by themselves at the end: ${name}`, async () => {
    const { browser, page } = await openTasmee(wav);
    if (range) await page.goto(BASE + '/tasmee' + range);
    await page.locator('ion-segment.check-level ion-segment-button[value=tajweed]').click();
    await page.getByRole('button', { name: ar.tasmee.start }).click();
    await expect(page.locator('.summary .score')).toBeVisible({ timeout: 120_000 });
    // The check runs without a tap: it ends with no mistakes, or with their list.
    const card = page.locator('.tajweed-card');
    await expect(card.getByText(ar.tajweed.none).or(card.locator('.tj').first()).or(card.getByText(ar.tajweed.failed))).toBeVisible({ timeout: 240_000 });
    await page.screenshot({ path: `test-results/tasmee-tajweed-${expectMistakes ? 'warsh' : 'hafs'}.png`, fullPage: true });
    expect(await card.getByText(ar.tajweed.failed).count(), 'the tajweed server did not answer').toBe(0);
    const none = await card.getByText(ar.tajweed.none).count();
    const text = (await card.locator('.tj').allInnerTexts()).join(' || ').replace(/\s+/g, ' ').slice(0, 900);
    console.log('tajweed', name, none ? 'no mistakes' : text);
    if (expectMistakes) {
      expect(none, 'the Warsh reading should be caught').toBe(0);
      // Its vowel: «عَسِيتُمْ» shown on «عَسَيْتُمْ».
      const marked = await page.locator('.recital .w.tajweed').evaluateAll((els) => els.map((e) => (e.textContent ?? '').replace(/[ً-ٰۖ-ۭ\s]/g, '')));
      expect(marked.some((t) => t.includes('عسيتم')), 'marked: ' + marked.join(' ')).toBe(true);
      // A tap on a coloured word opens its mistake in a sheet, and the arrows go to the next one.
      await page.locator('.recital .w.tajweed').first().click();
      const sheet = page.locator('.word-sheet');
      await expect(sheet).toBeVisible();
      await expect(sheet.locator('.ws-card').first()).toBeVisible();
      await page.waitForTimeout(300);
      await page.screenshot({ path: 'test-results/tasmee-word-sheet.png' });
      const first = await sheet.locator('.ws-word').innerText();
      if ((await page.locator('.recital .w.tajweed, .recital .w.wrong, .recital .w.skipped').count()) > 1) {
        await sheet.getByRole('button', { name: ar.tasmee.wsNext }).click();
        await expect(sheet.locator('.ws-word')).not.toHaveText(first);
      }
      await sheet.getByRole('button', { name: ar.common.close }).click();
      await expect(sheet).toHaveCount(0);
    }
    else expect(none, 'a correct reading should have no harakat/tajweed mistakes: ' + text).toBe(1);
    await browser.close();
  });
}

test('a word left out in the middle of an ayah is caught, and the harakat/tajweed of the rest are still checked', async () => {
  const { browser, page } = await openTasmee(WAV_WORDS);
  await page.locator('ion-segment.check-level ion-segment-button[value=tajweed]').click();
  await page.getByRole('button', { name: ar.tasmee.start }).click();
  await expect(page.locator('.summary .score')).toBeVisible({ timeout: 120_000 });
  const card = page.locator('.tajweed-card');
  await expect(card.getByText(ar.tajweed.none).or(card.locator('.tj').first()).or(card.getByText(ar.tajweed.failed))).toBeVisible({ timeout: 240_000 });
  await page.screenshot({ path: 'test-results/tasmee-words-left-out.png', fullPage: true });
  // Exactly the two words cut out are marked as left out.
  const skipped = (await page.locator('.recital .w.skipped').allInnerTexts()).map((t) => t.trim());
  console.log('left out:', skipped.join(' | '));
  // (Compared by their letters: the mushaf text and the test may order a shaddah and its vowel differently.)
  const bare = (w: string) => w.replace(/[ً-ٰٟۖ-ۭ]/g, '');
  expect(skipped.map(bare)).toEqual(['رب', 'غير']);
  expect(await page.locator('.recital .w.wrong').count()).toBe(0);
  expect(await card.getByText(ar.tajweed.failed).count(), 'the tajweed server did not answer').toBe(0);
  // The check reached the rest of the recitation (it says how much it checked).
  const coverage = await card.innerText();
  console.log('tajweed card:', coverage.replace(/\s+/g, ' ').slice(0, 400));
  const m = coverage.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).match(/فُحص (\d+) من (\d+)/);
  if (m) expect(Number(m[1])).toBeGreaterThanOrEqual(Number(m[2]) - 6);
  // A tap on a word left out says so.
  await page.locator('.recital .w.skipped').first().click();
  await expect(page.locator('.word-sheet')).toContainText(ar.tasmee.wsSkipped);
  await browser.close();
});

test('a long ayah read without a pause is cut between words, never in one (al-Baqarah 26-27)', async () => {
  await makeWav(WAV_LONG, [26, 27], 'Husary_128kbps', 2);
  const { browser, page } = await openTasmee(WAV_LONG);
  await page.goto(BASE + '/tasmee?sura=2&from=26&to=27');
  await page.getByRole('button', { name: ar.tasmee.start }).click();
  await expect(page.locator('.summary .score')).toBeVisible({ timeout: 180_000 });
  const bad = await page.locator('.recital .w.wrong, .recital .w.skipped').evaluateAll((els) => els.map((e) => e.className + ': ' + e.textContent));
  console.log('long ayah: score', await page.locator('.summary .score').textContent(), bad.join(' | '));
  // (Before, a word the cut fell in came back in two pieces: «بهذا» as «ا» and «هذا», «ويقطعون» as «ويقر» and «قطعون».)
  expect(bad).toEqual([]);
  await browser.close();
});
