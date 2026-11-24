import { WordResult, score } from './align';
import { ayahEnd, forgetSpan, markForgotten } from './forgot';

describe('tasmee: «I forgot»', () => {
  // Three ayat: 1 has 3 words, 2 has 4, 3 has 2.
  const ayah = [1, 1, 1, 2, 2, 2, 2, 3, 3];

  it('shows the word to recite next, then the one after it each time it is asked again', () => {
    expect(forgetSpan(ayah, 3, new Set())).toEqual({ from: 3, to: 3 });
    expect(forgetSpan(ayah, 3, new Set([3]))).toEqual({ from: 4, to: 4 });
    expect(forgetSpan(ayah, 3, new Set([3, 4, 5, 6]))).toEqual({ from: 7, to: 7 });
  });

  it('shows the rest of the ayah when asked for the whole ayah', () => {
    expect(forgetSpan(ayah, 3, new Set(), true)).toEqual({ from: 3, to: 6 });
    expect(forgetSpan(ayah, 4, new Set(), true)).toEqual({ from: 4, to: 6 });
    expect(ayahEnd(ayah, 0)).toBe(2);
    expect(ayahEnd(ayah, 8)).toBe(8);
  });

  it('shows nothing past the end of the range', () => {
    expect(forgetSpan(ayah, 9, new Set())).toBeNull();
    expect(forgetSpan(ayah, 8, new Set([8]))).toBeNull();
  });

  it('counts a word shown as a mistake once reached, recited or not, and keeps it the next word until then', () => {
    const r = (status: WordResult['status']): WordResult => ({ status, settled: false });
    const results = [r('correct'), r('correct'), r('correct'), r('correct'), r('skipped'), r('pending')];
    const marked = markForgotten(results, new Set([3, 4, 5]));
    expect(marked.map((x) => x.status)).toEqual(['correct', 'correct', 'correct', 'forgot', 'forgot', 'pending']);
    expect(score(marked)).toBeCloseTo(3 / 5);
    expect(markForgotten(results, new Set())).toBe(results);
  });
});
