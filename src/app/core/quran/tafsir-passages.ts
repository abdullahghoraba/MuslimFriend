/**
 * Splits passage-style tafsir (one long text per group of ayat, as in the Shamela edition of «في ظلال القرآن»)
 * into a text per ayah. A passage starts with a "[سورة البقرة (2) : الآيات 1 الى 29]" header and the ayat of the
 * passage, each closed by its number "(n)"; the commentary that follows quotes the ayah it is discussing in «…».
 * Each commentary paragraph is filed under the ayah it quotes (moving forward only), so ayah 2:5 shows what is said
 * about 2:5, not the whole passage. Paragraphs before the first quote go to the passage's first ayah; ayat the
 * commentary never quotes stay '' and are shown as covered by the ayah before them.
 */

const HEADER =
  /\[\s*سورة\s+[^\]\n]*?\(\s*(\d{1,3})\s*\)\s*:\s*(?:الآيات|الايات|الآية|الاية|آية|اية)\s*(\d{1,3})(?:\s*(?:الى|إلى)\s*(\d{1,3}))?\s*\]/g;

/** True when [text] holds at least one passage header. */
export function hasPassageHeader(text: string): boolean {
  HEADER.lastIndex = 0;
  return HEADER.test(text);
}

/** Letters only, without diacritics, with alif/ya/ta-marbuta forms unified: for matching a quote to an ayah. */
export function normArabic(s: string): string {
  return s
    .replace(/[ً-ٰٟۖ-ۭـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^ء-ي]+/g, ' ')
    .trim();
}

/**
 * [ayat] is one sura's texts (index = aya - 1) where some entries are passages; returns a new array with each
 * passage spread over its ayat. Entries without a header are kept as they are.
 */
export function splitPassages(sura: number, ayat: readonly string[]): string[] {
  const out = [...ayat];
  for (let i = 0; i < ayat.length; i++) {
    const text = ayat[i];
    if (!text || !hasPassageHeader(text)) continue;
    const pieces = splitEntry(sura, i + 1, text, ayat.length);
    if (!pieces) continue;
    out[i] = '';
    for (const [aya, body] of pieces) out[aya - 1] = out[aya - 1] ? `${out[aya - 1]}\n\n${body}` : body;
  }
  return out;
}

/** The pieces of one entry as [aya, text]; null when it does not look like a passage of this sura. */
function splitEntry(sura: number, at: number, text: string, ayas: number): [number, string][] | null {
  HEADER.lastIndex = 0;
  const heads = [...text.matchAll(HEADER)].filter((m) => Number(m[1]) === sura);
  if (!heads.length) return null;
  const pieces: [number, string][] = [];
  // Before the first header: the sura's opening line, e.g. "(2) سورة البقرة مدنيّة وآياتها ست وثمانون ومائتان".
  const lead = text.slice(0, heads[0].index).trim();
  for (let h = 0; h < heads.length; h++) {
    const m = heads[h];
    const from = Math.max(1, Math.min(ayas, Number(m[2])));
    const to = Math.max(from, Math.min(ayas, Number(m[3] ?? m[2])));
    const body = text.slice(m.index! + m[0].length, h + 1 < heads.length ? heads[h + 1].index : text.length);
    const split = splitPassage(body, from, to);
    if (h === 0 && lead) split.unshift([from, lead]);
    pieces.push(...split);
  }
  // A header of an ayah before this entry would be a malformed file: keep the text where it was.
  if (pieces.some(([a]) => a < at)) return null;
  return merge(pieces);
}

function merge(pieces: [number, string][]): [number, string][] {
  const byAya = new Map<number, string[]>();
  for (const [a, t] of pieces) if (t.trim()) byAya.set(a, [...(byAya.get(a) ?? []), t.trim()]);
  return [...byAya.entries()].sort((x, y) => x[0] - y[0]).map(([a, ts]) => [a, ts.join('\n')]);
}

/** One passage body (after its header): the ayat block, then commentary. */
function splitPassage(body: string, from: number, to: number): [number, string][] {
  // The ayat block: "(from)" … "(to)" in order; the commentary starts on the line after the last of them.
  const ayahNorm = new Map<number, string>();
  let pos = 0;
  let blockEnd = 0;
  for (let n = from; n <= to; n++) {
    const marker = body.indexOf(`(${n})`, pos);
    // A marker far away is a number in the commentary, not the end of an ayah.
    if (marker < 0 || (n > from && marker - pos > 3000)) break;
    ayahNorm.set(n, normArabic(body.slice(pos, marker)));
    pos = marker + `(${n})`.length;
    blockEnd = pos;
  }
  if (blockEnd) {
    const nl = body.indexOf('\n', blockEnd);
    blockEnd = nl < 0 ? body.length : nl;
  }
  const commentary = body
    .slice(blockEnd)
    // "… الحياة! 2- «ذلك الكتاب …»": a numbered point starts a new paragraph.
    .replace(/([.!؟?…:»])\s+(\d{1,2}\s?-\s)/g, '$1\n$2')
    .trim();
  if (!commentary) return [];
  const paras = commentary.split(/\n+/).map((p) => p.trim()).filter(Boolean);

  // Every «quote» in order, with the ayat of the passage it could come from.
  const quotes: { para: number; ayat: number[] }[] = [];
  paras.forEach((p, para) => {
    for (const q of p.matchAll(/«([^»]{2,600})»/g)) {
      const ayat = matchingAyat(q[1], ayahNorm);
      if (ayat.length) quotes.push({ para, ayat });
    }
  });
  // The commentary walks through the passage in order, but an introduction may quote ayat from far ahead
  // ("أفرأيتم اللات والعزى" in the opening of an-Najm). Keep the longest chain of quotes whose ayat never go
  // back, and drop the others.
  const kept = longestChain(quotes);
  const firstOf = new Map<number, number>();
  const lastOf = new Map<number, number>();
  for (const { para, aya } of kept) {
    if (!firstOf.has(para)) firstOf.set(para, aya);
    lastOf.set(para, aya);
  }

  const pieces: [number, string][] = [];
  let cur = from;
  let pending: string[] = [];
  let pendingAya = from;
  paras.forEach((p, para) => {
    if (!pending.length) pendingAya = firstOf.get(para) ?? cur;
    pending.push(p);
    cur = lastOf.get(para) ?? cur;
    // "ثم يأخذ السياق في بيان صفة المتقين:" introduces the quote in the next paragraph: both go with that quote.
    if (/:\s*$/.test(p) && para + 1 < paras.length) return;
    pieces.push([firstOf.get(para) ?? pendingAya, pending.join('\n')]);
    pending = [];
  });
  return pieces;
}

/** The ayat (of [ayahNorm]) a quote may come from. */
function matchingAyat(quote: string, ayahNorm: Map<number, string>): number[] {
  const norm = normArabic(quote);
  const words = norm.split(' ').filter(Boolean);
  const out: number[] = [];
  for (const [a, ayah] of ayahNorm) {
    if (!ayah) continue;
    // One word («الرحمن») only when it is the whole ayah.
    if (words.length < 2) {
      if (norm.length >= 4 && ayah === norm) out.push(a);
      continue;
    }
    const probe = words.slice(0, 4).join(' ');
    if (` ${ayah} `.includes(` ${probe} `) || (words.length >= 3 && ` ${norm} `.includes(` ${ayah} `))) out.push(a);
  }
  return out;
}

/** Longest subsequence of [quotes] (one aya picked per quote, at most) whose ayat never decrease. */
function longestChain(quotes: { para: number; ayat: number[] }[]): { para: number; aya: number }[] {
  // Patience sorting over (quote, aya) pairs; a quote's ayat go in descending order so it is used once at most.
  const nodes: { para: number; aya: number; prev: number }[] = [];
  const tails: number[] = []; // tails[k] = node ending the best chain of length k + 1
  for (const q of quotes) {
    for (const aya of [...q.ayat].sort((x, y) => y - x)) {
      let lo = 0;
      let hi = tails.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (nodes[tails[mid]].aya <= aya) lo = mid + 1;
        else hi = mid;
      }
      nodes.push({ para: q.para, aya, prev: lo > 0 ? tails[lo - 1] : -1 });
      tails[lo] = nodes.length - 1;
    }
  }
  const chain: { para: number; aya: number }[] = [];
  for (let i = tails.length ? tails[tails.length - 1] : -1; i >= 0; i = nodes[i].prev) chain.push(nodes[i]);
  return chain.reverse();
}
