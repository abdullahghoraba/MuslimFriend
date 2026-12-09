import texts from '../../../../public/assets/quran/text.json';
import metaJson from '../../../../public/assets/quran/meta.json';
import { QuranMeta, globalIndex, refAt } from './quran-utils';
import { findTarget, prepareAyah, rankAyat, spokenKey } from './quran-find';
import { prepareSearch, searchList } from '../util/search';

const meta = metaJson as QuranMeta;
const ayat = (texts as string[]).map(prepareAyah);
const index = new Map(meta.suras.map((s) => [s.index, prepareSearch(s.name, s.tname, s.ename)]));
const byName = (q: string) => searchList(meta.suras, q, (s) => [index.get(s.index)!]).map((s) => s.index);
const target = (q: string) => findTarget(q, (s) => meta.suras[s - 1].ayas, byName);
const top = (q: string, n = 5) => rankAyat(ayat, q).slice(0, n).map((r) => refAt(meta, r.index));
const scoreOf = (q: string, sura: number, aya: number) =>
  rankAyat(ayat, q).find((r) => r.index === globalIndex(meta, { sura, aya }))?.score ?? 0;

describe('Quran search: going to a sura, an ayah, a page', () => {
  it('reads a sura and an ayah however they are written', () => {
    for (const q of ['البقرة 255', 'البقره ٢٥٥', 'سورة البقرة آية 255', 'بقرة 255', '2:255', '٢:٢٥٥', '2 255', '2/255', 'Al-Baqarah 255', 'baqarah:255', '255 البقرة']) {
      expect(target(q), q).toEqual({ kind: 'ayah', sura: 2, aya: 255 });
    }
    expect(target('يس 12')).toEqual({ kind: 'ayah', sura: 36, aya: 12 });
    expect(target('سورة الكهف')).toEqual({ kind: 'sura', sura: 18 });
    expect(target('صفحة 50')).toEqual({ kind: 'page', page: 50 });
    expect(target('جزء 30')).toEqual({ kind: 'juz', juz: 30 });
  });

  it('does not go anywhere for an ayah that is not there, or for words', () => {
    expect(target('الفاتحة 8')).toBeNull();
    expect(target('2:300')).toBeNull();
    expect(target('صبر')).toBeNull();
    expect(target('ان الله مع الصابرين')).toBeNull();
  });
});

describe('Quran search: the ayat with a word, best first', () => {
  it('reads the mushaf spelling as it is said', () => {
    expect(spokenKey('ٱلْعَـٰلَمِينَ')).toBe('العالمين');
    expect(spokenKey('ٱلصَّلَوٰةَ')).toBe('الصلاه');
    expect(spokenKey('مُوسَىٰ')).toBe('موسي');
  });

  it('puts the word itself before words that only hold its letters', () => {
    // «علم» is «عِلْم», not «ٱلْعَـٰلَمِين» (its letters without the alif).
    expect(scoreOf('علم', 1, 2)).toBeLessThan(scoreOf('علم', 2, 32));
    const first = top('علم', 20);
    expect(first.some((r) => r.sura === 1 && r.aya === 2)).toBe(false);
    // With «و», «ب», «ال» in front it is still the word.
    expect(scoreOf('صبر', 2, 45)).toBe(100); // بِٱلصَّبْرِ
    expect(scoreOf('الصلاة', 2, 45)).toBe(100); // وَٱلصَّلَوٰةِ
    expect(scoreOf('الكتاب', 2, 2)).toBe(100); // ٱلْكِتَـٰبُ
  });

  it('finds a phrase as written first', () => {
    expect(top('ان الله مع الصابرين', 3)).toContainEqual({ sura: 2, aya: 153 });
    expect(scoreOf('يا ايها الذين امنوا', 2, 104)).toBeGreaterThanOrEqual(80);
  });
});
