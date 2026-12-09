import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { IonIcon, IonSearchbar, IonSpinner } from '@ionic/angular';
import { Preferences } from '@capacitor/preferences';
import { TranslatePipe } from '@ngx-translate/core';
import { AudioCatalogService, FullReciter } from '../../core/audio/audio-catalog.service';
import { QuranService } from '../../core/quran/quran.service';
import { Target, latinDigits } from '../../core/quran/quran-find';
import { AyahRef, TOTAL_PAGES, normalizeArabic, quranSearchKey } from '../../core/quran/quran-utils';
import { SettingsService } from '../../core/services/settings.service';

const RECENT_KEY = 'quranSearchRecent';
const PAGE_SIZE = 40;

/** Where a result takes the reader. */
export type FinderPick = { kind: 'ayah'; ref: AyahRef; query: string } | { kind: 'page'; page: number } | { kind: 'reciter'; reciter: FullReciter };

/**
 * The Quran search (the Quran tab's «بحث» and the mushaf's search button), as in Quran for Android: type a sura and an
 * ayah («البقرة 255», «2:255») to go there, or a word or phrase for the list of the ayat with it, the word itself first
 * and highlighted. Recent searches are kept.
 */
@Component({
  selector: 'app-quran-finder',
  imports: [TranslatePipe, IonSearchbar, IonSpinner, IonIcon],
  templateUrl: './quran-finder.component.html',
  styleUrl: './quran-finder.component.scss',
})
export class QuranFinderComponent {
  /** Reciters are found too (the Quran tab's search; not inside the mushaf). */
  readonly withReciters = input(false);
  readonly picked = output<FinderPick>();

  readonly quran = inject(QuranService);
  readonly catalog = inject(AudioCatalogService);
  private readonly settings = inject(SettingsService);
  readonly searchbar = viewChild(IonSearchbar);

  readonly lang = computed(() => this.settings.settings().language);
  readonly query = signal('');
  readonly shown = signal(PAGE_SIZE);
  readonly recent = signal<string[]>([]);

  private readonly text = computed(() => this.query().trim());
  /** «البقرة 255», «2:255», «سورة يس», «صفحة 50», «جزء 30». */
  readonly target = computed<Target | null>(() => (this.quran.ready() && this.text() ? this.quran.target(this.text()) : null));
  /** A bare number: that page (and the sura with that number). */
  readonly number = computed(() => {
    const v = latinDigits(this.text());
    return /^\d{1,3}$/.test(v) && +v >= 1 && +v <= TOTAL_PAGES ? +v : null;
  });
  readonly suraHits = computed(() => {
    if (!this.quran.ready() || !this.text()) return [];
    const t = this.target();
    if (t?.kind === 'ayah' || t?.kind === 'page' || t?.kind === 'juz') return [];
    const n = this.number();
    if (n) return n <= 114 ? [this.quran.sura(n)] : [];
    return this.quran.searchSuras(this.text()).slice(0, 6);
  });
  readonly reciters = computed<FullReciter[]>(() =>
    this.withReciters() && this.catalog.ready() && !this.number() && this.text().length >= 2 && !this.target()
      ? this.catalog.searchReciters(this.text(), 0, null, true).slice(0, 4)
      : [],
  );
  /** Words to look for in the ayat (Arabic letters; not a reference). */
  readonly searching = computed(() => {
    const t = this.target();
    return /[؀-ۿ]/.test(this.text()) && normalizeArabic(this.text()).replace(/ /g, '').length >= 2 && t?.kind !== 'ayah' && t?.kind !== 'page' && t?.kind !== 'juz';
  });
  private readonly found = computed(() => (this.quran.ready() && this.searching() ? this.quran.search(this.text(), 2000) : { hits: [], total: 0 }));
  readonly total = computed(() => this.found().total);
  /** The results shown so far, highlighted; [similar] marks the first of those that only hold the word's letters. */
  readonly hits = computed(() => {
    const words = normalizeArabic(this.text()).split(' ').filter((w) => w.length >= 2).map(quranSearchKey);
    const all = this.found().hits;
    const firstSimilar = all.findIndex((h) => h.score < 90);
    return all.slice(0, this.shown()).map((h, i) => ({
      ...h,
      parts: highlight(h.text, words.length ? words : [quranSearchKey(this.text())]),
      similar: i === firstSimilar && i > 0,
    }));
  });
  readonly more = computed(() => Math.min(this.found().hits.length, this.total()) > this.shown());

  constructor() {
    void Preferences.get({ key: RECENT_KEY }).then(({ value }) => {
      try {
        const list = JSON.parse(value ?? '[]');
        if (Array.isArray(list)) this.recent.set(list.filter((x) => typeof x === 'string').slice(0, 8));
      } catch {
        /* none */
      }
    });
  }

  focus(): void {
    // After the page's (or sheet's) animation, or the keyboard does not open.
    setTimeout(() => void this.searchbar()?.setFocus(), 150);
  }

  setQuery(value: string): void {
    this.query.set(value);
    this.shown.set(PAGE_SIZE);
  }

  digits(n: number): string {
    return new Intl.NumberFormat(this.lang() === 'ar' ? 'ar-EG' : undefined).format(n);
  }

  suraName(n: number): string {
    const s = this.quran.sura(n);
    return this.lang() === 'ar' ? s.name : `${s.tname}`;
  }

  /** Enter: the reference typed, or the only sura found. */
  submit(): void {
    const t = this.target();
    if (t) return this.go(t);
    const n = this.number();
    if (n) return this.pickPage(n);
    const hits = this.hits();
    if (hits.length === 1) this.pickAyah(hits[0]);
  }

  go(t: Target): void {
    if (t.kind === 'ayah') this.pickAyah({ sura: t.sura, aya: t.aya });
    else if (t.kind === 'sura') this.pickAyah({ sura: t.sura, aya: 1 });
    else if (t.kind === 'juz') this.pickAyah(this.quran.meta.juz[t.juz - 1]);
    else this.pickPage(t.page);
  }

  pickAyah(ref: AyahRef): void {
    this.remember();
    this.picked.emit({ kind: 'ayah', ref: { sura: ref.sura, aya: ref.aya }, query: this.searching() ? this.text() : '' });
  }

  pickPage(page: number): void {
    this.remember();
    this.picked.emit({ kind: 'page', page });
  }

  pickReciter(reciter: FullReciter): void {
    this.remember();
    this.picked.emit({ kind: 'reciter', reciter });
  }

  useRecent(q: string): void {
    this.setQuery(q);
  }

  async clearRecent(): Promise<void> {
    this.recent.set([]);
    await Preferences.remove({ key: RECENT_KEY });
  }

  private remember(): void {
    const q = this.text();
    if (!q) return;
    const list = [q, ...this.recent().filter((x) => x !== q)].slice(0, 8);
    this.recent.set(list);
    void Preferences.set({ key: RECENT_KEY, value: JSON.stringify(list) });
  }
}

/** Splits [text] into plain and highlighted parts where any of the search-key [words] occur (no HTML inserted). */
export function highlight(text: string, words: string[]): { text: string; match: boolean }[] {
  const normalized = quranSearchKey(text);
  const spans: [number, number][] = [];
  for (const q of words.filter(Boolean)) {
    for (let at = normalized.indexOf(q); at !== -1; at = normalized.indexOf(q, at + q.length)) spans.push([at, at + q.length]);
  }
  if (!spans.length) return [{ text, match: false }];
  spans.sort((a, b) => a[0] - b[0]);
  // Prefix lengths map normalised offsets back to the original text (with its tashkeel).
  // The و-for-alif rule looks one letter ahead, so it is applied to the whole ayah first (same length).
  const pre = text.replace(/و(?=ٰ)/g, 'ا');
  const lengths = Array.from({ length: text.length + 1 }, (_, i) => quranSearchKey(pre.slice(0, i)).length);
  const parts: { text: string; match: boolean }[] = [];
  let cursor = 0;
  for (const [from, to] of spans) {
    let start = lengths.findIndex((n) => n > from) - 1;
    let end = lengths.findIndex((n) => n >= to);
    if (start < 0) start = 0;
    if (end < 0) end = text.length;
    // Include trailing vocalisation marks belonging to the last matched letter.
    while (end < text.length && /[ً-ٰٟ]/.test(text[end])) end++;
    start = Math.max(cursor, start);
    if (start > cursor) parts.push({ text: text.slice(cursor, start), match: false });
    if (end > start) parts.push({ text: text.slice(start, end), match: true });
    cursor = Math.max(cursor, end);
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), match: false });
  return parts;
}
