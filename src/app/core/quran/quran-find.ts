import { normalizeArabic, quranSearchKey } from './quran-utils';

/**
 * The Quran search's two halves, kept apart from the service so they can be tested:
 * - findTarget(): what the reader asked to go to — «البقرة 255», «2:255», «سورة يس آية 12», «Baqarah 255»,
 *   «صفحة 50», «جزء عم» / «جزء 30».
 * - rankAyat(): the ayat with a word, best first — the word itself before words that only contain its letters
 *   («علم» finds «عِلْم» before «ٱلْعَـٰلَمِين»).
 */

export type Target =
  | { kind: 'ayah'; sura: number; aya: number }
  | { kind: 'sura'; sura: number }
  | { kind: 'page'; page: number }
  | { kind: 'juz'; juz: number };

/** Eastern Arabic and Persian digits as Latin digits. */
export function latinDigits(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
}

const SURA_WORDS = /^(سوره|سورت|surah|surat|sura|sourate|sure|suresi|سورۃ|سورة)$/i;
const AYAH_WORDS = /^(ايه|اية|آية|آيه|الايه|الاية|ايات|ayah|aya|ayat|verse|v|vers|verset|ayet|آیت|آیه)$/i;
const PAGE_WORDS = /^(صفحه|صفحة|الصفحه|الصفحة|page|p|pg|seite|página|pagina|sayfa|halaman|صفحہ)$/i;
const JUZ_WORDS = /^(جزء|الجزء|جز|juz|juzz|para|cüz|پاره|پارہ)$/i;

/**
 * What [query] asks to go to, or null. [suraByName] finds a sura from its name in any spelling (best first). A bare
 * number is left to the caller (it is both a page and a sura).
 */
export function findTarget(query: string, ayasOf: (sura: number) => number, suraByName: (name: string) => number[]): Target | null {
  const words = latinDigits(query)
    .trim()
    .replace(/[ً-ْٰ]/g, '')
    .split(/[\s:：/,،.\-_()﴿﴾]+/)
    .filter(Boolean);
  if (!words.length) return null;
  const isNum = (w: string) => /^\d{1,4}$/.test(w);
  const kind = (re: RegExp) => words.some((w) => re.test(normalizeArabic(w)) || re.test(w));
  const rest = words.filter((w) => ![SURA_WORDS, AYAH_WORDS, PAGE_WORDS, JUZ_WORDS].some((re) => re.test(normalizeArabic(w)) || re.test(w)));
  const nums = rest.filter(isNum).map(Number);
  const names = rest.filter((w) => !isNum(w));

  if (kind(PAGE_WORDS) && nums.length === 1 && !names.length) return nums[0] >= 1 && nums[0] <= 604 ? { kind: 'page', page: nums[0] } : null;
  if (kind(JUZ_WORDS) && nums.length === 1 && !names.length) return nums[0] >= 1 && nums[0] <= 30 ? { kind: 'juz', juz: nums[0] } : null;

  const ayah = (sura: number, aya: number): Target | null =>
    sura >= 1 && sura <= 114 && aya >= 1 && aya <= ayasOf(sura) ? { kind: 'ayah', sura, aya } : null;
  // «2:255», «2 255», «2/255».
  if (!names.length && nums.length === 2) return ayah(nums[0], nums[1]);
  if (!names.length) return null;
  // A sura's name with or without an ayah: «البقرة 255», «255 البقرة», «سورة يس», «Al-Baqarah:255».
  if (nums.length > 1) return null;
  const sura = suraByName(names.join(' '))[0];
  if (!sura) return null;
  if (!nums.length) return kind(SURA_WORDS) || names.length ? { kind: 'sura', sura } : null;
  return ayah(sura, nums[0]);
}

/**
 * A word's key as it is said: like quranSearchKey, but the alifs are kept, and a dagger alif (or a و written for an
 * alif) is an alif, so «ٱلْعَـٰلَمِينَ» is «العالمين» and «ٱلصَّلَوٰةَ» «الصلاة» (as ordinarily written).
 */
export function spokenKey(s: string): string {
  return normalizeArabic(
    s
      .replace(/و(?=ٰ)/g, 'ا')
      .replace(/([ىي])ٰ/g, '$1') // «موسىٰ», «علىٰ»: the alif is the ى itself
      .replace(/ٰ/g, 'ا'),
  ).replace(/اا+/g, 'ا');
}

/** Letters that join the front of a word (و ف, ب ك ل, ال), tried off in turn. */
function stems(word: string, al: string): string[] {
  const out = [word];
  for (const p of ['و', 'ف']) if (word.startsWith(p) && word.length > p.length + 1) out.push(word.slice(p.length));
  for (const w of [...out]) for (const p of ['ب', 'ك', 'ل']) if (w.startsWith(p) && w.length > 2) out.push(w.slice(1));
  for (const w of [...out]) if (w.startsWith(al) && w.length > al.length + 1) out.push(w.slice(al.length));
  // «لله», «للذين»: ل with ال.
  for (const w of [...out]) if (w.startsWith('لل') && w.length > 3) out.push(w.slice(2));
  return out;
}

/** An ayah's words, ready for ranking (prepared once). */
export interface AyahWords {
  spoken: string[];
  key: string[];
  /** The whole ayah's keys, words separated by one space and with none. */
  spokenText: string;
  keyText: string;
  keyJoined: string;
}

export function prepareAyah(text: string): AyahWords {
  const raw = text.split(/\s+/).filter((w) => normalizeArabic(w));
  const spoken = raw.map(spokenKey);
  const key = raw.map(quranSearchKey);
  const keyText = key.join(' ');
  return { spoken, key, spokenText: spoken.join(' '), keyText, keyJoined: keyText.replace(/ /g, '') };
}

/**
 * How well an ayah matches the query (0: not at all):
 * 100 the word itself · 90 the same word spelled otherwise (alifs) · 70 a word beginning with it (يعلمون for علم) ·
 * 40 a word with its letters inside. A phrase of several words: 100 as written, 85 with other spellings, 60 its words
 * in any order.
 */
export function matchScore(a: AyahWords, query: string): number {
  const qs = spokenKey(query);
  const qk = quranSearchKey(query);
  if (!qk) return 0;
  if (qs.includes(' ')) {
    if (` ${a.spokenText} `.includes(` ${qs} `)) return 100;
    if (a.keyText.includes(qk)) return 85;
    if (a.keyJoined.includes(qk.replace(/ /g, ''))) return 80;
    const parts = qk.split(' ').filter((w) => w.length >= 2);
    return parts.length > 1 && parts.every((w) => a.keyText.includes(w)) ? 60 : 0;
  }
  if (!a.keyText.includes(qk)) return 0;
  let best = 40;
  for (let i = 0; i < a.key.length && best < 100; i++) {
    if (!a.key[i].includes(qk)) continue;
    if (stems(a.spoken[i], 'ال').includes(qs)) best = 100;
    else if (stems(a.key[i], 'ل').includes(qk)) best = Math.max(best, 90);
    else if (stems(a.key[i], 'ل').some((s) => s.startsWith(qk))) best = Math.max(best, 70);
  }
  return best;
}

/** The ayat matching [query], best first (and in the mushaf's order among equals): their indexes and scores. */
export function rankAyat(ayat: AyahWords[], query: string): { index: number; score: number }[] {
  const out: { index: number; score: number }[] = [];
  ayat.forEach((a, index) => {
    const score = matchScore(a, query);
    if (score) out.push({ index, score });
  });
  return out.sort((x, y) => y.score - x.score || x.index - y.index);
}
