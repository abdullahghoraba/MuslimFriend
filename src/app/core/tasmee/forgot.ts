import { WordResult } from './align';

/**
 * «نسيت» in tasmee' from memory: the reader is stuck and asks to be shown where to go on. The words shown count as
 * forgotten (a mistake, like a word said wrongly), whether or not the reader then recites them.
 */

/**
 * The word to show when the reader says they forgot: the first one from [position] (the word to recite next) not
 * shown already, so asking again goes on word by word. With [whole], up to the end of its ayah. [ayah] is each word's
 * ayah number. Null at the end of the range.
 */
export function forgetSpan(ayah: number[], position: number, forgotten: ReadonlySet<number>, whole = false): { from: number; to: number } | null {
  let from = Math.max(0, position);
  while (from < ayah.length && forgotten.has(from)) from++;
  if (from >= ayah.length) return null;
  return { from, to: whole ? ayahEnd(ayah, from) : from };
}

/** The last word of word [i]'s ayah. */
export function ayahEnd(ayah: number[], i: number): number {
  let to = i;
  while (to + 1 < ayah.length && ayah[to + 1] === ayah[i]) to++;
  return to;
}

/**
 * The results with the forgotten words marked 'forgot' once reached (recited after being shown, or passed by). A word
 * shown but not recited yet stays 'pending': it is still the word to recite next.
 */
export function markForgotten(results: WordResult[], forgotten: ReadonlySet<number>): WordResult[] {
  if (!forgotten.size) return results;
  return results.map((r, i) => (forgotten.has(i) && r.status !== 'pending' ? { ...r, status: 'forgot' as const, heard: undefined } : r));
}
