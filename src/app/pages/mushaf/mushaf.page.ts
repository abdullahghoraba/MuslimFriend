import { Location } from '@angular/common';
import { SearchSelectComponent, numberOptions } from '../../shared/search-select.component';
import { Component, ElementRef, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { Preferences } from '@capacitor/preferences';
import {
  ActionSheetController,
  AlertController,
  IonBackButton,
  IonButton,
  IonButtons,
  IonContent,
  IonFooter,
  IonHeader,
  IonIcon,
  IonRange,
  IonModal,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ModalController,
  RangeCustomEvent,
  ToastController,
  NavController,
  Platform,
  createGesture,
} from '@ionic/angular';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { KhatmahService } from '../../core/quran/khatmah.service';
import { MARK_COLORS, MarkColor, MarksService } from '../../core/quran/marks.service';
import { HifzService } from '../../core/quran/hifz.service';
import { AyahRef, TOTAL_PAGES, splitBasmala } from '../../core/quran/quran-utils';
import { Ayah, QuranService } from '../../core/quran/quran.service';
import { RECITERS, RecitationService, RepeatMode } from '../../core/quran/recitation.service';
import { HapticsService } from '../../core/services/haptics.service';
import { SettingsService } from '../../core/services/settings.service';
import { ShareService } from '../../core/services/share.service';
import { TafsirSheetComponent } from './tafsir-sheet.component';
import { SuraIntroSheetComponent } from './sura-intro-sheet.component';
import { isRtl } from '../../core/models';
import { ReadingScreenService } from '../../core/services/reading-screen.service';
import { AyahActionId, AyahActionsService } from '../../core/services/ayah-actions.service';
import { AyahActionsOrderComponent } from './ayah-actions-order.component';
import { TafsirLibraryService } from '../../core/quran/tafsir-library.service';
import { WordByWordSheetComponent } from './word-by-word-sheet.component';
import { ReciterPickerComponent } from './reciter-picker.component';
import { EDITIONS, MushafEditionsService } from '../../core/quran/mushaf-editions.service';
import { MushafLayout, ayahWords } from '../../core/quran/mushaf-layout';
import { TajweedPart, alignTajweed } from '../../core/quran/tajweed';
import { SelectTextsDirective } from '../../shared/select-texts.directive';
import { MadinahQcfData, QPC_BASMALA, QcfRun, ayahMark, qcfBasmala, qcfFamily, surahGlyph } from '../../core/quran/madinah-page';
import { QcfFitDirective } from './qcf-fit.directive';
import { SuraBannerComponent } from './sura-banner.component';

type MushafTheme = 'paper' | 'sepia' | 'night';

interface PageBlock {
  /** Sura heading before this ayah (first ayah of a sura). */
  suraHeader?: { sura: number; name: string; ayas: number; type: string };
  basmala: boolean;
  /** The basmala exactly as written before this ayah in the source text. */
  basmalaText: string;
  ayah: Ayah;
  text: string;
  /** The ayah's number, shown where it ends ('' when it runs on to the next page). */
  num: string;
  /** The page starts in the middle of this ayah (Shamarly). */
  continued?: boolean;
  /** Colour-tajweed runs of the text (and of the basmala) when the tajweed mushaf is chosen. */
  parts?: TajweedPart[];
  basmalaParts?: TajweedPart[];
}

/** A row of a printed page («صفحة كالمطبوع»): its sura frame, basmala or words (glyphs of the page's font). */
type PrintRow = { kind: 'title'; sura: number } | { kind: 'basmala' } | { kind: 'text'; words: { ayah: Ayah; glyph: string }[] };

const VIEW_PREFS = 'mushafView';
/** A page counts as read for khatmah after being on screen this long. */
const READ_AFTER_MS = 3000;

/**
 * The mushaf: Tanzil Uthmani text in Amiri Quran, on the Madinah mushaf's 604 pages or the Shamarly mushaf's 522
 * (where pages break inside ayat, as printed).
 * Swipe to turn pages (RTL like a printed mushaf), tap an ayah for tafsir, recitation, bookmarks
 * (coloured), star, highlight, note, copy and share.
 */
/** Arabic-Indic numerals (the print's): 502 -> ٥٠٢. */
const indic = (n: number) => String(n).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);

/** The juz in words, as the print heads its pages («الجزء السادس والعشرون»). */
const JUZ_WORDS = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر',
  'الحادي عشر', 'الثاني عشر', 'الثالث عشر', 'الرابع عشر', 'الخامس عشر', 'السادس عشر', 'السابع عشر', 'الثامن عشر',
  'التاسع عشر', 'العشرون', 'الحادي والعشرون', 'الثاني والعشرون', 'الثالث والعشرون', 'الرابع والعشرون',
  'الخامس والعشرون', 'السادس والعشرون', 'السابع والعشرون', 'الثامن والعشرون', 'التاسع والعشرون', 'الثلاثون'];

@Component({
  selector: 'app-mushaf',
  imports: [
    SearchSelectComponent,
    TranslatePipe, IonHeader, IonToolbar, IonButtons, IonBackButton, IonTitle, IonButton, IonIcon, IonContent,
    IonFooter, IonRange, IonSelect, SelectTextsDirective, IonSelectOption, IonSpinner, IonModal, QcfFitDirective, SuraBannerComponent,
  ],
  templateUrl: './mushaf.page.html',
  styleUrls: ['./mushaf.page.scss', './reading-sheet.scss'],
})
export class MushafPage {
  /** Route param. */
  readonly pageParam = input<string>('1', { alias: 'page' });
  readonly sura = input<string | undefined>();
  readonly aya = input<string | undefined>();
  /** Set when opened from a hifz plan («ابدأ الحفظ»): today's new portion is marked as a range. */
  readonly hifzPlan = input<string | undefined>(undefined, { alias: 'hifz' });
  /** Set by «استمع وكرّر»: ask how many times to repeat, then play the marked portion. */
  readonly repeatParam = input<string | undefined>(undefined, { alias: 'repeat' });
  /** A page of the Shamarly mushaf (from its scanned pages), when it is the chosen mushaf. */
  readonly shamarlyPage = input<string | undefined>(undefined, { alias: 'sp' });
  /** Set by the Friday al-Kahf card: reading here leaves the saved place («متابعة القراءة») where it was. */
  readonly visit = input<string | undefined>();
  /** ?ed=shamarly|tajweed|madinah: read this mushaf (the Mushafs page's «Open») without changing the chosen one. */
  readonly edParam = input<string | undefined>(undefined, { alias: 'ed' });
  /** The mushaf shown: the one asked for in the link, else the chosen one. */
  private edition(): string {
    const ed = this.edParam();
    return ed === 'shamarly' || ed === 'tajweed' || ed === 'madinah' ? ed : this.editions.current();
  }

  readonly quran = inject(QuranService);
  readonly marks = inject(MarksService);
  readonly recitation = inject(RecitationService);
  readonly hifz = inject(HifzService);
  readonly editions = inject(MushafEditionsService);
  private readonly khatmah = inject(KhatmahService);
  private readonly settings = inject(SettingsService);
  private readonly readingScreen = inject(ReadingScreenService);
  private readonly haptics = inject(HapticsService);
  private readonly share = inject(ShareService);
  private readonly translate = inject(TranslateService);
  private readonly location = inject(Location);
  private readonly modals = inject(ModalController);
  private readonly tafsirLib = inject(TafsirLibraryService);
  private readonly sheets = inject(ActionSheetController);
  private readonly alerts = inject(AlertController);
  private readonly toasts = inject(ToastController);
  readonly nav = inject(NavController);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly colors = MARK_COLORS;
  readonly repeatOptions: RepeatMode[] = [1, 2, 3, 5, 7, 10, 15, 20, 0];
  readonly speeds = [0.75, 1, 1.25, 1.5];
  /** The colour key of the tajweed mushaf (Dar al-Ma'rifah colours, as on quran.com). */
  readonly tajweedLegend = [
    { rule: 'madda_necessary', ar: 'مد لازم ٦' },
    { rule: 'madda_obligatory', ar: 'مد واجب ٤–٥' },
    { rule: 'madda_permissible', ar: 'مد جائز ٢–٤–٦' },
    { rule: 'madda_normal', ar: 'مد طبيعي ٢' },
    { rule: 'ghunnah', ar: 'غنة' },
    { rule: 'ikhafa', ar: 'إخفاء' },
    { rule: 'idgham_ghunnah', ar: 'إدغام بغنة' },
    { rule: 'idgham_wo_ghunnah', ar: 'إدغام بلا غنة' },
    { rule: 'iqlab', ar: 'إقلاب' },
    { rule: 'qalaqah', ar: 'قلقلة' },
    { rule: 'ham_wasl', ar: 'لا يُنطق' },
  ];

  readonly page = signal(1);
  readonly selected = signal<AyahRef | null>(null);
  /**
   * The selected ayah's tafsir (al-Muyassar, in the app) at a glance in its bar: read without another tap; a tap on it
   * opens the tafsir panel (other tafasir, translations, next and previous ayah).
   */
  readonly glance = signal<string | null>(null);
  private readonly glanceLoad = effect(() => {
    const sel = this.selected();
    this.glance.set(null);
    // One ayah (a long press selects a range of one); a longer range has no single tafsir to show.
    const r = this.range();
    if (!sel || this.lang() !== 'ar' || (r && r.from !== r.to)) return;
    void this.quran.tafsir('muyassar', sel).then((text) => {
      const now = this.selected();
      if (now && now.sura === sel.sura && now.aya === sel.aya) this.glance.set(text || null);
    }).catch(() => undefined);
  });
  /** The ayah opened on (continue reading, a link, «go to»): lit up for a moment to show where it is. */
  readonly flash = signal<AyahRef | null>(null);
  private flashTimer?: ReturnType<typeof setTimeout>;

  flashAyah(a: AyahRef): void {
    clearTimeout(this.flashTimer);
    this.flash.set(a);
    this.flashTimer = setTimeout(() => this.flash.set(null), 2600);
  }

  isFlash(a: AyahRef): boolean {
    const f = this.flash();
    return !!f && f.sura === a.sura && f.aya === a.aya;
  }
  readonly settingsOpen = signal(false);
  readonly themes: readonly MushafTheme[] = ['paper', 'sepia', 'night'];
  readonly theme = signal<MushafTheme>('paper');
  readonly quranScale = signal(1);
  readonly slide = signal<'none' | 'next' | 'prev'>('none');
  readonly lang = computed(() => this.settings.settings().language);
  /** Arabic, Urdu, Persian: «previous» points right. */
  readonly rtl = computed(() => isRtl(this.lang()));
  /** quran.com tajweed markup per ayah, set while the colour-tajweed mushaf is the chosen one. */
  readonly tajweed = signal<string[] | null>(null);
  readonly editionName = computed(() => {
    const e = EDITIONS.find((x) => x.id === this.edition()) ?? EDITIONS[0];
    return this.lang() === 'ar' ? e.nameAr : e.nameEn;
  });

  /** Page layout: the Madinah mushaf's, or the Shamarly mushaf's when it is the chosen mushaf. */
  readonly layout = signal<MushafLayout | null>(null);
  readonly pageCount = computed(() => this.layout()?.pages ?? TOTAL_PAGES);
  readonly shamarly = computed(() => this.layout()?.id === 'shamarly');

  /** The plain Madinah mushaf (not the tajweed or Shamarly one): in the King Fahd Complex's text and font. */
  readonly madinahPlain = computed(() => this.layout()?.id === 'madinah' && this.edition() === 'madinah');
  /** «طريقة العرض» of the Madinah mushaf: flowing text (the default) or the printed page. */
  readonly madinahView = signal<'flow' | 'print'>('flow');
  /** Each ayah's King Fahd Complex text, once loaded, for the flowing Madinah pages. */
  readonly qpcTexts = signal<string[] | null>(null);
  readonly flowQpc = computed(() => this.madinahPlain() && !!this.qpcTexts());
  readonly ayahMark = ayahMark;
  readonly qpcBasmala = QPC_BASMALA;
  /** The printed page keeps its own size: a larger text size shows the flowing text instead. */
  // The printed page stays the printed page at any text size (it is always fitted to the screen, as in Quran for
  // Android); the text size applies to the flowing view.
  readonly printWanted = computed(() => this.madinahPlain() && this.madinahView() === 'print');
  private readonly qcf = signal<MadinahQcfData | null>(null);
  /** The font of the printed page shown, once loaded. */
  private readonly qcfFont = signal<{ page: number; family: string } | null>(null);
  /** Printed pages whose font could not be downloaded (offline the first time): they show the flowing text. */
  private readonly qcfFailed = signal<ReadonlySet<number>>(new Set());
  private printOfflineToast = false;
  // A page whose font is already loaded (turned to, or loaded ahead) is drawn at once, in the same element: no spinner
  // in between, and the type keeps its fitted size instead of starting from the default and shrinking.
  readonly printFamily = computed(() => (this.fontsReady().has(this.page()) ? qcfFamily(this.page()) : (this.qcfFont()?.family ?? '')));
  /** The basmala as page 1 prints it (in page 1's font), once that font has loaded; until then the KFGQPC text. */
  readonly printBasmala = signal<string[] | null>(null);
  readonly basmalaFamily = qcfFamily(1);
  /** The surah-name font («سورة …» in the print's calligraphy), once loaded; until then the banner's own lettering. */
  readonly surahNamesFamily = signal('');
  readonly surahGlyph = surahGlyph;
  readonly printRows = computed<PrintRow[] | null>(() => {
    if (!this.printWanted() || !this.quran.ready()) return null;
    const data = this.qcf();
    const p = this.page();
    if (!data || (this.qcfFont()?.page !== p && !this.fontsReady().has(p))) return null;
    return this.rowsOf(data, p);
  });

  /** The printed page [p]'s lines: titles, the basmala, and each ayah's words as glyphs of that page's font. */
  private rowsOf(data: MadinahQcfData, p: number): PrintRow[] {
    return (data.pages[p - 1] ?? []).map((line): PrintRow => {
      if (line[0] === 's') return { kind: 'title', sura: line[1] as number };
      if (line[0] === 'b') return { kind: 'basmala' };
      return {
        kind: 'text',
        words: (line as QcfRun[]).flatMap(([index, glyphs]) => {
          const ayah = this.quran.ayahAt(index);
          return glyphs.map((glyph) => ({ ayah, glyph }));
        }),
      };
    });
  }

  // ---- turning the page with the finger -------------------------------------------------------------------------
  /** Printed pages whose font is loaded (this page and the ones either side, loaded ahead). */
  private readonly fontsReady = signal<ReadonlySet<number>>(new Set());
  /** While a finger drags the page: the page it is turning to, drawn underneath. */
  readonly under = signal<number | null>(null);
  readonly underRows = computed<PrintRow[] | null>(() => {
    const p = this.under();
    const data = this.qcf();
    if (!p || !data || !this.printWanted() || !this.quran.ready() || !this.fontsReady().has(p)) return null;
    return this.rowsOf(data, p);
  });
  readonly underFamily = computed(() => (this.under() ? qcfFamily(this.under()!) : ''));
  /** The flowing text of the page underneath (the other views). */
  readonly underText = computed(() => {
    const p = this.under();
    const layout = this.layout();
    if (!p || !layout || !this.quran.ready() || this.underRows()) return '';
    return layout.pieces(p).map((x) => this.quran.ayahAt(x.index).text).join(' ');
  });
  readonly underLabel = computed(() => String(this.under() ?? ''));
  /** Waiting for the printed page's font: a spinner, rather than the flowing text for a moment. */
  readonly printLoading = computed(() => this.printWanted() && !this.printRows() && !this.qcfFailed().has(this.page()));

  readonly blocks = computed<PageBlock[]>(() => {
    const layout = this.layout();
    if (!this.quran.ready() || !layout) return [];
    // The plain Madinah pages show the King Fahd Complex's text, which its font was drawn for.
    const qpc = this.madinahPlain() ? this.qpcTexts() : null;
    return layout.pieces(this.page()).map(({ index, from, to }) => {
      const ayah = this.quran.ayahAt(index);
      const split = splitBasmala(ayah, ayah.text);
      const s = this.quran.sura(ayah.sura);
      const whole = from === 0 && to === undefined;
      const text = (whole && qpc?.[index]) || (whole ? split.text : ayahWords(split.text).slice(from, to).join(' '));
      const tj = whole ? this.tajweed() : null;
      return {
        suraHeader: ayah.aya === 1 && from === 0 ? { sura: s.index, name: s.name, ayas: s.ayas, type: s.type } : undefined,
        basmala: split.basmala && from === 0,
        basmalaText: qpc ? QPC_BASMALA : split.basmalaText,
        ayah,
        text,
        num: to === undefined ? String(ayah.aya) : '',
        continued: from > 0,
        // The text stays the Tanzil text; only the colours come from the tajweed markup.
        parts: tj ? (alignTajweed(split.text, tj[ayah.index]) ?? undefined) : undefined,
        basmalaParts: tj && split.basmala ? (alignTajweed(split.basmalaText, tj[0]) ?? undefined) : undefined,
      };
    });
  });

  readonly header = computed(() => {
    const first = this.blocks()[0]?.ayah;
    if (!first) return { sura: '', juz: '', hizb: '' };
    const q = this.quran.quarterOf(first);
    const ar = this.lang() === 'ar';
    const hizb = Math.ceil(q / 4);
    const rub = ((q - 1) % 4) + 1;
    return {
      sura: ar ? `سورة ${this.quran.sura(first.sura).name}` : this.quran.sura(first.sura).tname,
      juz: ar ? `الجزء ${this.quran.juzOf(first)}` : `Juz ${this.quran.juzOf(first)}`,
      hizb: ar
        ? `الحزب ${hizb}${rub > 1 ? ` · ${['', '', 'ربع', 'نصف', 'ثلاثة أرباع'][rub]}` : ''}`
        : `Hizb ${hizb}${rub > 1 ? ` · ${['', '', '¼', '½', '¾'][rub]}` : ''}`,
    };
  });

  readonly pageLabel = computed(() => String(this.page()));

  /**
   * The printed page's frame, as Ayah and the print set it: above the page the juz (in words) and the sura, below it
   * the hizb and the page number in one ornament (Arabic numerals in Arabic).
   */
  readonly frame = computed(() => this.frameOf(this.page()));
  /** The same frame for the page underneath while the finger turns: the two pages look alike, nothing moves. */
  readonly underFrame = computed(() => {
    const u = this.under();
    return u ? this.frameOf(u) : null;
  });

  /** From the page's number and its first ayah (no waiting for the page's text or font). */
  frameOf(p: number): { juz: string; sura: string; hizb: string; page: string } | null {
    const layout = this.layout();
    if (!layout || !this.quran.ready()) return null;
    const firstIndex = layout.pieces(p)[0]?.index;
    if (firstIndex === undefined) return null;
    const first = this.quran.ayahAt(firstIndex);
    const ar = this.lang() === 'ar';
    const juz = this.quran.juzOf(first);
    const hizb = Math.ceil(this.quran.quarterOf(first) / 4);
    return {
      juz: ar ? 'الجزء ' + JUZ_WORDS[juz - 1] : 'Juz ' + juz,
      sura: ar ? this.quran.sura(first.sura).name : this.quran.sura(first.sura).tname,
      // The print's own numerals in Arabic (٥٠٢), as Ayah shows them.
      hizb: ar ? 'الحزب ' + indic(hizb) : 'Hizb ' + hizb,
      page: ar ? indic(p) : String(p),
    };
  }

  /**
   * Reading the printed page full screen (as in Ayah and Quran for Android): the toolbar and the page slider show on
   * a tap and hide on the next; a long press selects an ayah.
   */
  readonly chrome = signal(false);
  // A selection keeps the page full screen: the toolbar over the page hid the first ayah chosen (the bar below, or
  // above, and the back button close it).
  readonly immersive = computed(() => !!this.printRows() && !this.chrome() && !this.settingsOpen());
  /** The page the reader came from by the slider (to go back to it). */
  readonly slidFrom = signal<number | null>(null);

  /** A tap on the page, outside any ayah: closes a selection, or (printed page) shows / hides the toolbar. */
  contentTap(): void {
    if (this.selected()) this.selected.set(null);
    else if (this.printRows()) this.toggleChrome();
  }

  toggleChrome(): void {
    this.chrome.update((c) => !c);
  }

  /** The page slider: the page under the thumb while it moves, the page itself when it is let go. */
  slideTo(value: unknown): void {
    const p = Math.round(Number(value));
    if (!p || p === this.page()) return;
    if (this.slidFrom() === null) this.slidFrom.set(this.page());
    this.goTo(p, 'none');
  }

  backToSlidFrom(): void {
    const from = this.slidFrom();
    this.slidFrom.set(null);
    if (from) this.goTo(from, 'none');
  }
  /** Bookmarks placed on this page (shown as coloured ribbons). */
  readonly pageBookmarks = computed(() => {
    const layout = this.layout();
    if (!layout || !this.quran.ready()) return [];
    return this.marks.bookmarks().filter((b) => layout.pageOf(this.quran.ayah(b).index) === this.page());
  });

  private readTimer?: ReturnType<typeof setTimeout>;

  constructor() {
    // The printed page: its font, downloaded once per page (and the pages either side, so turning does not wait).
    effect(() => {
      if (!this.printWanted()) return;
      const p = this.page();
      untracked(() => void this.loadPrintPage(p));
    });
    // Follow the recitation onto the next page.
    effect(() => {
      const cur = this.recitation.current();
      if (!cur || !this.quran.ready()) return;
      if (!this.layout()) return;
      const p = this.pageOfRef(cur);
      untracked(() => {
        if (p !== this.page()) this.goTo(p, p > this.page() ? 'next' : 'prev');
        queueMicrotask(() => this.scrollToAyah(cur));
      });
    });
  }

  async ionViewWillEnter(): Promise<void> {
    // Tafsirs with sura introductions («مقدمة» on the sura titles); never holds up the page.
    void this.tafsirLib.loadImported();
    void this.ayahActions.load();
    await Promise.all([this.quran.load(), this.marks.load(), this.khatmah.load(), this.recitation.loadPrefs(), this.loadView(), this.hifz.load(), this.editions.load()]);
    this.tajweed.set(this.edition() === 'tajweed' ? await this.editions.tajweedText() : null);
    if (this.edition() === 'madinah' && !this.qpcTexts()) {
      // It ships with the app; if it cannot be read, the pages show the Tanzil text instead.
      this.qpcTexts.set(await this.editions.madinahQpcTexts().catch(() => null));
    }
    this.layout.set(await this.loadLayout());
    const sura = Number(this.sura());
    const aya = Number(this.aya());
    // Links give the Madinah page (and often the ayah): in the Shamarly mushaf, open the page holding that ayah.
    let p = clampPage(Number(this.pageParam()), TOTAL_PAGES);
    if (sura && aya) p = this.pageOfRef({ sura, aya });
    else if (this.shamarly() && Number(this.shamarlyPage())) p = clampPage(Number(this.shamarlyPage()), this.pageCount());
    else if (this.shamarly()) p = this.pageOfRef(this.quran.pageAyahs(p)[0] ?? { sura: 1, aya: 1 });
    this.goTo(p, 'none');
    if (sura && aya) {
      const ref = { sura, aya };
      // From a hifz plan: today's portion (within this sura) is selected as a range; otherwise («continue reading», a
      // link) the ayah only lights up for a moment: a selection opened its bar, which hid the page until it was closed.
      const planId = Number(this.hifzPlan());
      if (!planId) this.flashAyah(ref);
      else this.selected.set(ref);
      if (planId) {
        const portion = this.hifz.today(planId).newPortion.filter((r) => r.sura === sura);
        const last = portion[portion.length - 1];
        if (last && last.aya > aya) {
          this.rangeTo.set(last.aya);
          this.rangeMode.set(true);
        }
      }
      setTimeout(() => this.scrollToAyah(ref), 250);
      if (this.repeatParam()) void this.repeatSelected();
    }
  }

  /** Memorised/learning marker colour for an ayah (hifz plans). */
  hifzColor(a: AyahRef): string | null {
    const m = this.hifz.memorizedIndex().get(this.key(a));
    return m ? (MARK_COLORS.find((c) => c.id === m.color)?.hex ?? null) : null;
  }

  /** «حفظ»: mark the selected ayah(s) as memorised / being learnt in a plan, or remove them. */
  async hifzAction(): Promise<void> {
    const refs = this.selectedRefs();
    if (!refs.length) return;
    const plans = this.hifz.list();
    if (!plans.length) {
      await this.toast('mushaf.hifzNoPlan');
      void this.nav.navigateForward('/hifz');
      return;
    }
    const choosePlan = async (status: 'learning' | 'memorized' | null) => {
      const apply = (planId: number) => void this.hifz.markRange(planId, refs, status).then(() => this.toast(status ? 'mushaf.hifzSaved' : 'mushaf.hifzRemoved'));
      if (plans.length === 1) return apply(plans[0].id);
      const sheet = await this.sheets.create({
        header: this.translate.instant('mushaf.hifzChoosePlan'),
        buttons: [
          ...plans.map((p) => ({ text: p.name, handler: () => apply(p.id) })),
          { text: this.translate.instant('common.cancel'), role: 'cancel' },
        ],
      });
      await sheet.present();
    };
    const sheet = await this.sheets.create({
      header: this.translate.instant('mushaf.hifz'),
      buttons: [
        { text: this.translate.instant('mushaf.hifzMemorized'), handler: () => void choosePlan('memorized') },
        { text: this.translate.instant('mushaf.hifzLearning'), handler: () => void choosePlan('learning') },
        { text: this.translate.instant('mushaf.hifzRemove'), role: 'destructive', handler: () => void choosePlan(null) },
        { text: this.translate.instant('mushaf.hifzPlans'), handler: () => void this.nav.navigateForward('/hifz') },
        { text: this.translate.instant('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
  }

  /** The page, once drawn (after the Quran's text has loaded): the finger can turn it from then on. */
  private readonly surface = viewChild<ElementRef<HTMLElement>>('surface');
  private gestureOn?: HTMLElement;
  private readonly turnWithFinger = effect(() => {
    const el = this.surface()?.nativeElement;
    if (el && el !== this.gestureOn) {
      this.gestureOn = el;
      this.enablePageTurn(el);
    }
  });

  private enablePageTurn(el: HTMLElement): void {
    // Turning pages like a book (and like the Ayah app): the page it turns to lies beside this one and both slide
    // together with the finger; letting go past a quarter of the width (or with a flick) turns it, otherwise both
    // slide back. Dragging right reaches the next page, as in a printed mushaf. Only a clearly sideways movement
    // turns the page (an up-and-down scroll that drifts a little never does), and the page does not scroll while
    // it turns. Styles are set on the elements directly: no change detection per frame.
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const target = (dx: number) => (dx > 0 ? this.page() + 1 : this.page() - 1);
    const beside = () => this.host.nativeElement.querySelector<HTMLElement>('.page-under');
    const width = () => el.clientWidth || window.innerWidth;
    // Where the neighbouring page sits while the page is moved by dx: just off the edge it comes in from.
    // A gutter between the two pages while they slide (as in Ayah: the spine between two sheets).
    const GUTTER = 14;
    const besideAt = (dx: number) => `translateX(${dx > 0 ? dx - width() - GUTTER : dx + width() + GUTTER}px)`;
    const move = (dx: number, turnable: boolean) => {
      el.style.transform = `translateX(${turnable ? dx : dx * 0.2}px)`;
      const b = beside();
      if (b) {
        b.style.transition = 'none';
        b.style.transform = turnable ? besideAt(dx) : 'translateX(100%)';
      }
    };
    // A turn still sliding into place when the finger comes back is finished at once, so quick turns follow each other.
    let settling: { timer: ReturnType<typeof setTimeout>; finish: () => void } | null = null;
    const settle = (dx: number, turn: boolean, after: () => void) => {
      const ease = reduced ? 'none' : 'transform 0.26s cubic-bezier(0.22, 0.8, 0.3, 1)';
      const b = beside();
      el.style.transition = ease;
      el.style.transform = turn ? `translateX(${Math.sign(dx) * (width() + GUTTER)}px)` : 'translateX(0)';
      if (b) {
        b.style.transition = ease;
        // Turned: it takes the page's place. Not turned: back off the edge it came in from.
        b.style.transform = turn ? 'translateX(0)' : `translateX(${dx > 0 ? -width() - GUTTER : width() + GUTTER}px)`;
      }
      const finish = () => {
        if (!settling) return;
        clearTimeout(settling.timer);
        settling = null;
        el.style.transition = '';
        el.style.transform = '';
        el.classList.remove('dragging');
        after();
      };
      settling = { timer: setTimeout(finish, reduced ? 0 : 270), finish };
    };
    // The finger's speed over its last 100 ms: a quick flick turns the page however short it is.
    let samples: { t: number; x: number }[] = [];
    let startedAt = 0;
    const speed = () => {
      const last = samples[samples.length - 1];
      const first = samples.find((s) => last.t - s.t <= 100) ?? last;
      return last.t > first.t ? (last.x - first.x) / (last.t - first.t) : 0;
    };
    const gesture = createGesture({
      el,
      gestureName: 'mushaf-swipe',
      // A short, slightly slanted thumb flick still counts as turning the page.
      threshold: 10,
      maxAngle: 40,
      direction: 'x',
      disableScroll: true,
      onStart: () => {
        settling?.finish();
        samples = [];
        startedAt = performance.now();
        el.style.transition = 'none';
        el.classList.add('dragging');
      },
      onMove: (d) => {
        samples.push({ t: performance.now(), x: d.deltaX });
        if (samples.length > 12) samples.shift();
        const p = target(d.deltaX);
        const turnable = p >= 1 && p <= this.pageCount();
        if (turnable && this.under() !== p) this.under.set(p);
        move(d.deltaX, turnable);
      },
      onEnd: (d) => {
        const p = target(d.deltaX);
        samples.push({ t: performance.now(), x: d.deltaX });
        const v = speed() || d.velocityX;
        // A flick: quick (over within 300 ms of the page starting to move), or still fast when the finger lifts.
        const quick = performance.now() - startedAt < 300;
        const flick = Math.abs(d.deltaX) > 20 && (quick || (Math.sign(v) === Math.sign(d.deltaX) && Math.max(Math.abs(v), Math.abs(d.velocityX)) > 0.25));
        const turn = p >= 1 && p <= this.pageCount() && (Math.abs(d.deltaX) > width() * 0.22 || flick);
        settle(d.deltaX, turn, () => {
          // The neighbouring page, now in place, becomes the page: no second slide.
          if (turn) this.goTo(p, 'none');
          this.under.set(null);
        });
      },
    });
    gesture.enable(true);
  }

  ionViewWillLeave(): void {
    this.readingScreen.stop();
    clearTimeout(this.readTimer);
    this.backSub?.unsubscribe();
  }

  private readonly platform = inject(Platform);
  private backSub?: { unsubscribe(): void };

  ionViewDidEnter(): void {
    // The screen stays on while the Quran is read (unless turned off in Settings).
    this.readingScreen.start();
    // The back button first closes what is open on the page (an ayah's bar, the toolbar), then leaves the mushaf.
    this.backSub?.unsubscribe();
    this.backSub = this.platform.backButton.subscribeWithPriority(20, (next) => {
      if (this.selected()) this.selected.set(null);
      else if (this.settingsOpen()) this.settingsOpen.set(false);
      else next();
    });
  }

  next(): void {
    if (this.page() < this.pageCount()) this.goTo(this.page() + 1, 'next');
  }

  /** The page of this mushaf where [ref] begins. */
  pageOfRef(ref: AyahRef): number {
    const layout = this.layout();
    return layout && this.quran.ready() ? layout.pageOf(this.quran.ayah(ref).index) : this.quran.pageOf(ref);
  }

  /** Tasmee' of the marked ayat (or from the selected ayah to the end of the page). */
  openTasmee(): void {
    const r = this.range();
    if (!r) return;
    let to = r.to;
    if (r.to === r.from) {
      const onPage = this.blocks().filter((b) => b.ayah.sura === r.sura && b.ayah.aya >= r.from).map((b) => b.ayah.aya);
      to = Math.max(r.from, ...onPage);
    }
    void this.nav.navigateForward(['/hifz'], { queryParams: { tab: 'tasmee', sura: r.sura, from: r.from, to } });
  }

  /** The Shamarly mushaf's scanned page, as printed. */
  openScan(): void {
    void this.nav.navigateForward(['/mushaf-edition', 'shamarly', this.page()]);
  }

  private async loadLayout(): Promise<MushafLayout> {
    if (this.edition() === 'shamarly') {
      try {
        return await this.editions.shamarlyLayout((sura, aya) => this.quran.ayah({ sura, aya }).index);
      } catch {
        /* offline before the first load: the Madinah pages */
      }
    }
    return {
      id: 'madinah',
      pages: TOTAL_PAGES,
      pieces: (p) => this.quran.pageAyahs(p).map((a) => ({ index: a.index, from: 0 })),
      pageOf: (index) => this.quran.pageOf(this.quran.ayahAt(index)),
    };
  }

  prev(): void {
    if (this.page() > 1) this.goTo(this.page() - 1, 'prev');
  }

  goTo(page: number, slide: 'none' | 'next' | 'prev'): void {
    const p = clampPage(page, this.pageCount());
    this.slide.set(slide);
    this.page.set(p);
    this.selected.set(null);
    this.host.nativeElement.querySelector('ion-content')?.scrollToTop(0);
    // Saved places (last read, khatmah) count Madinah pages, the same whichever mushaf is read.
    const pieces = this.layout()?.pieces(p) ?? [];
    const first = this.quran.ready() && pieces.length ? this.quran.ayahAt(pieces.find((x) => x.from === 0)?.index ?? pieces[0].index) : undefined;
    const madinah = first ? this.quran.pageOf(first) : p;
    this.location.replaceState(`/mushaf/${this.shamarly() ? madinah : p}`);
    if (first && !this.visit()) void this.quran.setLastRead(madinah, first);
    clearTimeout(this.readTimer);
    const last = this.quran.ready() && pieces.length ? this.quran.pageOf(this.quran.ayahAt(pieces[pieces.length - 1].index)) : madinah;
    this.readTimer = setTimeout(() => {
      for (let m = madinah; m <= last; m++) void this.khatmah.recordPageRead(m);
    }, READ_AFTER_MS);
    setTimeout(() => this.slide.set('none'), 260);
  }

  // ---- ayah state -----------------------------------------------------------------------

  key(a: AyahRef): string {
    return `${a.sura}:${a.aya}`;
  }

  highlightColor(a: AyahRef): string | null {
    const m = this.marks.markIndex().get(this.key(a))?.find((x) => x.kind === 'highlight');
    return m?.color ? (MARK_COLORS.find((c) => c.id === m.color)?.hex ?? null) : null;
  }

  isStarred(a: AyahRef): boolean {
    return !!this.marks.markIndex().get(this.key(a))?.some((x) => x.kind === 'star');
  }

  hasNote(a: AyahRef): boolean {
    return !!this.marks.markIndex().get(this.key(a))?.some((x) => x.kind === 'note');
  }

  isPlaying(a: AyahRef): boolean {
    const c = this.recitation.current();
    return !!c && c.sura === a.sura && c.aya === a.aya;
  }

  isSelected(a: AyahRef): boolean {
    const r = this.range();
    return !!r && a.sura === r.sura && a.aya >= r.from && a.aya <= r.to;
  }

  /**
   * Tap: another ayah is selected instead; the selected ayah is unselected; in a range, a tap on its first or last
   * ayah takes it out of the range, and on one inside it selects that ayah alone. (A long press on another ayah
   * makes a range up to it.)
   */
  select(a: AyahRef, event: Event): void {
    event.stopPropagation();
    if (this.longPressed) {
      this.longPressed = false;
      return;
    }
    // The printed page reads like a book: a tap shows or hides the toolbar; a long press selects the ayah.
    if (this.printRows() && !this.selected()) {
      this.toggleChrome();
      return;
    }
    this.haptics.tap();
    const r = this.range();
    if (r && this.isSelected(a)) {
      if (r.from === r.to) this.selected.set(null);
      else if (a.aya === r.from) this.selectRange(r.sura, r.from + 1, r.to);
      else if (a.aya === r.to) this.selectRange(r.sura, r.from, r.to - 1);
      else this.selectRange(a.sura, a.aya, a.aya);
      return;
    }
    this.selectRange(a.sura, a.aya, a.aya);
  }

  /**
   * On the printed page, as in Quran for Android: the selected ayah's actions are a small bar floating beside it,
   * above the ayah when there is room and below it otherwise, its arrow pointing at the ayah; the rest of the page
   * stays in sight (a bar across the bottom of the screen hid the ayat after the one chosen). A selection that fills
   * the page gets the bar at the top, over the page's heading.
   */
  readonly pop = signal<{ top: number; below: boolean; arrow: number | null } | null>(null);
  readonly popColors = signal(false);
  /** The ayah's actions in the reader's order: the first at once, the others under «more». */
  readonly ayahActions = inject(AyahActionsService);

  runAction(id: AyahActionId): void {
    const run: Record<AyahActionId, () => unknown> = {
      tafsir: () => this.openTafsir(),
      listen: () => this.playFromSelected(),
      highlight: () => this.popColors.set(!this.popColors()),
      copy: () => this.copy(),
      share: () => this.shareAyah(),
      words: () => this.openWords(),
      repeat: () => this.repeatSelected(),
      bookmark: () => this.bookmark(),
      readingMark: () => this.markReading(),
      star: () => this.toggleStar(),
      note: () => this.editNote(),
      hifz: () => this.hifzAction(),
      tasmee: () => this.openTasmee(),
    };
    void run[id]();
  }

  /** «ترتيب الأزرار»: the reader puts the ayah's actions in the order they use them. */
  async orderActions(): Promise<void> {
    const modal = await this.modals.create({ component: AyahActionsOrderComponent, breakpoints: [0, 1], initialBreakpoint: 1 });
    await modal.present();
  }
  /** The bar's other actions, opened by «more». */
  readonly popMore = signal(false);
  private readonly placePop = effect(() => {
    const r = this.range();
    const print = !!this.printRows();
    this.recitation.current();
    this.popColors();
    this.popMore();
    untracked(() => {
      if (!r || !print) return this.pop.set(null);
      requestAnimationFrame(() => requestAnimationFrame(() => this.measurePop()));
    });
  });
  private readonly resetPopColors = effect(() => {
    this.selected();
    untracked(() => {
      this.popColors.set(false);
      this.popMore.set(false);
    });
  });

  private measurePop(): void {
    const root = this.host.nativeElement;
    const els = [...root.querySelectorAll<HTMLElement>('.page-surface .print-page .qcf-word.selected')];
    if (!els.length) return this.pop.set(null);
    const rects = els.map((e) => e.getBoundingClientRect());
    const top = Math.min(...rects.map((x) => x.top));
    const bottom = Math.max(...rects.map((x) => x.bottom));
    const height = root.querySelector<HTMLElement>('.ayah-pop')?.offsetHeight || 72;
    const safe = (name: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0;
    const minTop = safe('--ion-safe-area-top') + 6;
    // Above the player when it is showing, else above the navigation bar.
    const footer = root.querySelector<HTMLElement>('ion-footer');
    const maxBottom = (footer ? footer.getBoundingClientRect().top : window.innerHeight - safe('--ion-safe-area-bottom')) - 6;
    const gap = 12;
    // The arrow points at the middle of the selection's first line (above) or last line (below).
    const line = (y: number) => rects.filter((x) => Math.abs(x.top - y) < x.height / 2);
    const middle = (xs: DOMRect[]) => (Math.min(...xs.map((x) => x.left)) + Math.max(...xs.map((x) => x.right))) / 2;
    if (top - gap - height >= minTop) {
      this.pop.set({ top: top - gap - height, below: false, arrow: middle(line(top)) });
    } else if (bottom + gap + height <= maxBottom) {
      this.pop.set({ top: bottom + gap, below: true, arrow: middle(line(Math.max(...rects.map((x) => x.top)))) });
    } else {
      this.pop.set({ top: minTop, below: false, arrow: null });
    }
  }

  /** Selects ayat [from..to] of a sura (one ayah when from = to). */
  private selectRange(sura: number, from: number, to: number): void {
    this.chrome.set(false);
    this.selected.set({ sura, aya: from });
    this.rangeTo.set(to > from ? to : null);
    this.rangeMode.set(to > from);
  }

  // ---- range selection: long-press an ayah, then tap another (or use the From/To lists) ----

  /** End of the marked range (an ayah number in the selected ayah's sura); null = single ayah. */
  readonly rangeTo = signal<number | null>(null);
  readonly rangeMode = signal(false);
  readonly range = computed(() => {
    const s = this.selected();
    if (!s) return null;
    const t = this.rangeTo() ?? s.aya;
    return { sura: s.sura, from: Math.min(s.aya, t), to: Math.max(s.aya, t) };
  });
  readonly isRange = computed(() => {
    const r = this.range();
    return !!r && r.to > r.from;
  });
  readonly ayahPick = computed(() => numberOptions(this.suraAyat().length, (n: number) => this.ayahNumber(n)));
  /** Ayah numbers of the selected sura, for the From/To lists. */
  readonly suraAyat = computed(() => {
    const r = this.range();
    return r && this.quran.ready() ? Array.from({ length: this.quran.sura(r.sura).ayas }, (_, i) => i + 1) : [];
  });
  private pressTimer?: ReturnType<typeof setTimeout>;
  private pressAt = { x: 0, y: 0 };
  private longPressed = false;
  private readonly resetRange = effect(() => {
    if (!this.selected()) {
      untracked(() => {
        this.rangeTo.set(null);
        this.rangeMode.set(false);
      });
    }
  });

  pressStart(a: AyahRef, e: PointerEvent): void {
    this.longPressed = false;
    this.pressAt = { x: e.clientX, y: e.clientY };
    clearTimeout(this.pressTimer);
    this.pressTimer = setTimeout(() => {
      this.longPressed = true;
      this.haptics.tap();
      // With an ayah (or a range) selected, a long press on another ayah of the sura makes a range up to it.
      const r = this.range();
      if (r && r.sura === a.sura && !this.isSelected(a)) this.selectRange(a.sura, Math.min(r.from, a.aya), Math.max(r.to, a.aya));
      else this.selectRange(a.sura, a.aya, a.aya);
    }, 450);
  }

  pressMove(e: PointerEvent): void {
    if (Math.hypot(e.clientX - this.pressAt.x, e.clientY - this.pressAt.y) > 10) clearTimeout(this.pressTimer);
  }

  pressEnd(): void {
    clearTimeout(this.pressTimer);
  }

  setRangeFrom(value: unknown): void {
    const r = this.range();
    const n = Number(value);
    if (!r || !n) return;
    this.selected.set({ sura: r.sura, aya: Math.min(n, r.to) });
    this.rangeTo.set(Math.max(n, r.to));
    this.rangeMode.set(true);
  }

  setRangeTo(value: unknown): void {
    const r = this.range();
    const n = Number(value);
    if (!r || !n) return;
    this.selected.set({ sura: r.sura, aya: Math.min(r.from, n) });
    this.rangeTo.set(Math.max(r.from, n));
    this.rangeMode.set(true);
  }

  /** Every ayah in the current selection, in order. */
  private selectedRefs(): AyahRef[] {
    const r = this.range();
    if (!r) return [];
    return Array.from({ length: r.to - r.from + 1 }, (_, i) => ({ sura: r.sura, aya: r.from + i }));
  }

  ayahNumber(n: number): string {
    return String(n);
  }

  private scrollToAyah(a: AyahRef): void {
    this.host.nativeElement.querySelector(`[data-ayah="${this.key(a)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  // ---- actions --------------------------------------------------------------------------

  /** The «مقدمة» button's label for [sura]'s title, '' when no tafsir has an introduction for it. */
  introButton(sura: number): string {
    return this.tafsirLib.introSources(sura).length ? this.translate.instant('tafsirLib.intro') : '';
  }

  introAria(sura: number): string {
    const s = this.quran.sura(sura);
    return this.translate.instant('tafsirLib.introOf', { name: this.lang() === 'ar' ? s.name : s.tname });
  }

  /** The sura's introduction from a tafsir that has one (في ظلال القرآن). */
  async openIntro(sura: number, event?: Event): Promise<void> {
    event?.stopPropagation();
    const modal = await this.modals.create({
      component: SuraIntroSheetComponent,
      componentProps: { sura },
      breakpoints: [0, 0.5, 1],
      initialBreakpoint: 1,
    });
    await modal.present();
  }

  async openTafsir(): Promise<void> {
    const ref = this.selected();
    if (!ref) return;
    const modal = await this.modals.create({
      component: TafsirSheetComponent,
      componentProps: { ayahRef: ref },
      // Up to 1: Ionic does not resize sheet content, so a lower top breakpoint leaves the prev / next ayah arrows
      // at the end of a long tafsir below the screen edge, under the phone's navigation buttons.
      breakpoints: [0, 0.5, 1],
      initialBreakpoint: 0.5,
    });
    await modal.present();
  }

  /** The words of the selected ayah with their meanings. */
  async openWords(): Promise<void> {
    const ref = this.selected();
    if (!ref) return;
    const modal = await this.modals.create({
      component: WordByWordSheetComponent,
      componentProps: { ayahRef: ref },
      breakpoints: [0, 0.5, 1],
      initialBreakpoint: 0.5,
    });
    await modal.present();
  }

  async pickReciter(): Promise<void> {
    const modal = await this.modals.create({
      component: ReciterPickerComponent,
      componentProps: { current: this.recitation.prefs().reciterId, lang: this.lang() },
      breakpoints: [0, 0.6, 1],
      initialBreakpoint: 1,
    });
    await modal.present();
    const { data } = await modal.onWillDismiss<string>();
    if (data && data !== this.recitation.prefs().reciterId) await this.recitation.setPrefs({ reciterId: data });
  }

  async playFromSelected(): Promise<void> {
    const r = this.range();
    if (r && this.isRange()) {
      await this.recitation.play({ sura: r.sura, aya: r.from }, { sura: r.sura, aya: r.to });
      if (this.recitation.error()) await this.toast('mushaf.audioError');
      return;
    }
    const ref = this.selected() ?? this.blocks()[0]?.ayah;
    if (!ref) return;
    await this.recitation.play(ref);
    if (this.recitation.error()) await this.toast('mushaf.audioError');
  }

  /** Memorisation: choose how many times each ayah repeats, then play the selected ayah or range. */
  async repeatSelected(): Promise<void> {
    const t = (key: string, params?: object) => this.translate.instant(key, params);
    const sheet = await this.sheets.create({
      header: t('mushaf.repeatHow'),
      buttons: [
        ...this.repeatOptions
          .filter((r) => r !== 1)
          .map((r) => ({
            text: r === 0 ? t('mushaf.repeatEndless') : t('mushaf.repeatTimes', { n: r }),
            handler: () => void this.playRepeated(r),
          })),
        { text: t('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
  }

  private async playRepeated(times: RepeatMode): Promise<void> {
    const r = this.range();
    if (!r) return;
    await this.recitation.setPrefs({ repeatEach: times });
    await this.recitation.play({ sura: r.sura, aya: r.from }, { sura: r.sura, aya: r.to });
    if (this.recitation.error()) await this.toast('mushaf.audioError');
  }

  /** Plays the whole page (repeat settings apply). */
  async playPage(): Promise<void> {
    const b = this.blocks();
    if (!b.length) return;
    await this.recitation.play(b[0].ayah, b[b.length - 1].ayah);
    if (this.recitation.error()) await this.toast('mushaf.audioError');
  }

  /** "علامة القراءة": remember this ayah to come back to (shown on the Quran tab). */
  async markReading(): Promise<void> {
    const ref = this.selected();
    if (!ref) return;
    await this.quran.setReadingMark(this.quran.pageOf(ref), ref);
    await this.toast('mushaf.readingMarkSet');
  }

  async toggleStar(): Promise<void> {
    const ref = this.selected();
    if (!ref) return;
    const on = await this.marks.toggleStar(ref);
    await this.toast(on ? 'mushaf.starred' : 'mushaf.unstarred');
  }

  /** Colours every ayah in the selection (one ayah or a marked range). */
  async highlight(color: MarkColor | null): Promise<void> {
    const refs = this.selectedRefs();
    if (!refs.length) return;
    const apply = async (c: MarkColor | null, tag?: string) => {
      for (const ref of refs) await this.marks.setHighlight(ref, c, tag);
    };
    if (color === null) {
      await apply(null);
      return;
    }
    const tags = this.marks.tags();
    const alert = await this.alerts.create({
      header: this.translate.instant('mushaf.tagTitle'),
      message: this.translate.instant('mushaf.tagHint'),
      inputs: [{ name: 'tag', type: 'text', placeholder: tags.slice(0, 3).join('، ') || this.translate.instant('mushaf.tagExample') }],
      buttons: [
        { text: this.translate.instant('mushaf.noTag'), handler: () => void apply(color) },
        { text: this.translate.instant('common.save'), handler: (d: { tag?: string }) => void apply(color, d.tag?.trim() || undefined) },
      ],
    });
    await alert.present();
  }

  async editNote(): Promise<void> {
    const ref = this.selected();
    if (!ref) return;
    const existing = this.marks.markIndex().get(this.key(ref))?.find((m) => m.kind === 'note')?.note ?? '';
    const alert = await this.alerts.create({
      header: this.translate.instant('mushaf.note'),
      inputs: [{ name: 'note', type: 'textarea', value: existing, placeholder: this.translate.instant('mushaf.notePlaceholder') }],
      buttons: [
        { text: this.translate.instant('common.cancel'), role: 'cancel' },
        ...(existing ? [{ text: this.translate.instant('common.delete'), role: 'destructive', handler: () => void this.marks.setNote(ref, null) }] : []),
        { text: this.translate.instant('common.save'), handler: (d: { note?: string }) => void this.marks.setNote(ref, d.note ?? '') },
      ],
    });
    await alert.present();
  }

  /** Coloured bookmarks: move an existing one here, or create a new one. */
  async bookmark(): Promise<void> {
    const ref = this.selected() ?? this.blocks()[0]?.ayah;
    if (!ref) return;
    const sheet = await this.sheets.create({
      header: this.translate.instant('mushaf.bookmarkHere'),
      buttons: [
        ...this.marks.bookmarks().map((b) => ({
          text: `${this.translate.instant('mushaf.moveBookmark')}: ${b.name}`,
          cssClass: `bm-${b.color}`,
          handler: () => void this.marks.moveBookmark(b.id, ref, this.quran.pageOf(ref)).then(() => this.toast('mushaf.bookmarkMoved')),
        })),
        { text: this.translate.instant('mushaf.newBookmark'), handler: () => void this.newBookmark(ref) },
        { text: this.translate.instant('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
  }

  /** Two steps, because an Ionic alert can't mix a text field with radios (the radios lose their labels). */
  private async newBookmark(ref: AyahRef): Promise<void> {
    const used = new Set(this.marks.bookmarks().map((b) => b.color));
    const first = MARK_COLORS.find((c) => !used.has(c.id)) ?? MARK_COLORS[0];
    const pick = await this.alerts.create({
      header: this.translate.instant('mushaf.newBookmark'),
      inputs: MARK_COLORS.map((c) => ({
        type: 'radio' as const, label: this.translate.instant(`mushaf.colors.${c.id}`), value: c.id, checked: c.id === first.id,
      })),
      buttons: [
        { text: this.translate.instant('common.cancel'), role: 'cancel' },
        { text: this.translate.instant('common.next'), handler: (color: MarkColor) => void this.nameBookmark(ref, color ?? first.id) },
      ],
    });
    await pick.present();
  }

  private async nameBookmark(ref: AyahRef, color: MarkColor): Promise<void> {
    const colorName = this.translate.instant(`mushaf.colors.${color}`);
    const alert = await this.alerts.create({
      header: this.translate.instant('mushaf.newBookmark'),
      inputs: [{ name: 'name', type: 'text', value: colorName, placeholder: this.translate.instant('mushaf.bookmarkName') }],
      buttons: [
        { text: this.translate.instant('common.cancel'), role: 'cancel' },
        {
          text: this.translate.instant('common.save'),
          handler: (data: { name?: string }) => {
            const name = data?.name?.trim() || colorName;
            void this.marks.addBookmark(name, color, ref, this.quran.pageOf(ref)).then(() => this.toast('mushaf.bookmarkAdded'));
          },
        },
      ],
    });
    await alert.present();
  }

  async copy(): Promise<void> {
    const text = this.selectedText();
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      await this.toast('mushaf.copied');
    } catch {
      await this.share.shareText(this.translate.instant('app.name'), text);
    }
  }

  /** Shares the selected ayah(s) as a picture or as text. */
  async shareAyah(): Promise<void> {
    const r = this.range();
    const text = this.selectedText();
    if (!r || !text) return;
    const t = (key: string) => this.translate.instant(key);
    const sheet = await this.sheets.create({
      header: t('common.share'),
      buttons: [
        { text: t('share.asImage'), icon: 'image-outline', data: 'image' },
        { text: t('share.asText'), icon: 'document-text-outline', data: 'text' },
        { text: t('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
    const { data } = await sheet.onDidDismiss();
    if (data === 'text') {
      await this.share.shareText(t('app.name'), text);
    } else if (data === 'image') {
      const where = r.to > r.from ? `${r.from}–${r.to}` : String(r.from);
      await this.share.sharePassage({
        title: t('app.name'),
        arabic: this.selectedRefs().map((ref) => `${splitBasmala(ref, this.quran.ayah(ref).text).text} ﴿${ref.aya}﴾`).join(' '),
        source: `${this.quran.sura(r.sura).name} · ${where}`,
        brand: t('app.name'),
        quran: true,
      }).catch(() => void this.toast('reader.shareFailed'));
    }
  }

  /** The selected ayah(s) with their numbers, then the reference, e.g. "[البقرة: 255–257]". */
  private selectedText(): string {
    const r = this.range();
    if (!r) return '';
    const s = this.quran.sura(r.sura);
    const body = this.selectedRefs()
      .map((ref) => `${splitBasmala(ref, this.quran.ayah(ref).text).text} ﴿${ref.aya}﴾`)
      .join(' ');
    const where = r.to > r.from ? `${r.from}–${r.to}` : String(r.from);
    return `${body}\n[${s.name}: ${where}]`;
  }

  async goToPrompt(): Promise<void> {
    const alert = await this.alerts.create({
      header: this.translate.instant('mushaf.goTo'),
      inputs: [{ name: 'q', type: 'text', placeholder: this.translate.instant('mushaf.goToHint') }],
      buttons: [
        { text: this.translate.instant('common.cancel'), role: 'cancel' },
        {
          text: this.translate.instant('common.done'),
          handler: (d: { q?: string }) => {
            const q = (d.q ?? '').trim().replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
            const m = q.match(/^(\d{1,3})\s*[:：]\s*(\d{1,3})$/);
            if (m) {
              const sura = Math.min(114, Math.max(1, +m[1]));
              const aya = Math.min(this.quran.sura(sura).ayas, Math.max(1, +m[2]));
              const ref = { sura, aya };
              this.goTo(this.pageOfRef(ref), 'none');
              this.flashAyah(ref);
              setTimeout(() => this.scrollToAyah(ref), 200);
            } else if (/^\d+$/.test(q)) {
              this.goTo(+q, 'none');
            }
          },
        },
      ],
    });
    await alert.present();
  }

  // ---- view settings ---------------------------------------------------------------------

  private async loadView(): Promise<void> {
    const { value } = await Preferences.get({ key: VIEW_PREFS });
    if (!value) {
      this.theme.set(document.documentElement.classList.contains('ion-palette-dark') ? 'night' : 'paper');
      return;
    }
    try {
      const v = JSON.parse(value) as { theme?: MushafTheme; scale?: number; view?: string };
      if (v.theme) this.theme.set(v.theme);
      if (v.scale) this.quranScale.set(v.scale);
      if (v.view === 'print') this.madinahView.set('print');
    } catch {
      /* defaults */
    }
  }

  async setTheme(value: unknown): Promise<void> {
    if (value !== 'paper' && value !== 'sepia' && value !== 'night') return;
    this.theme.set(value);
    await this.saveView();
  }

  /** − / + buttons beside the text-size slider. */
  async stepScale(delta: number): Promise<void> {
    this.quranScale.set(Math.round(Math.min(1.8, Math.max(0.8, this.quranScale() + delta)) * 100) / 100);
    await this.saveView();
  }

  async setScale(e: RangeCustomEvent): Promise<void> {
    this.quranScale.set(Number(e.detail.value));
    await this.saveView();
  }

  /** «طريقة العرض»: flowing text or the printed page (the Madinah mushaf). */
  async setMadinahView(value: unknown): Promise<void> {
    if (value !== 'flow' && value !== 'print') return;
    this.madinahView.set(value);
    await this.saveView();
  }

  private async loadPrintPage(p: number): Promise<void> {
    try {
      const data = this.qcf() ?? (await this.editions.madinahQcf());
      this.qcf.set(data);
      const family = await this.editions.qcfFont(p, data.font);
      if (this.qcfFailed().has(p)) this.qcfFailed.update((s) => new Set([...s].filter((x) => x !== p)));
      if (this.page() === p) this.qcfFont.set({ page: p, family });
      const ready = (n: number) => this.fontsReady.update((s) => (s.has(n) ? s : new Set(s).add(n)));
      ready(p);
      // Two pages either side, ahead of time: a page turned with the finger shows the next one underneath, and quick
      // turns one after another find their page's font already there.
      for (const n of [p + 1, p - 1, p + 2, p - 2]) if (n >= 1 && n <= TOTAL_PAGES) void this.editions.qcfFont(n, data.font).then(() => ready(n)).catch(() => {});
      if (!this.printBasmala()) {
        void this.editions.qcfFont(1, data.font).then(() => this.printBasmala.set(qcfBasmala(data))).catch(() => {});
      }
      if (!this.surahNamesFamily()) void this.editions.qcfSurahNames().then((f) => this.surahNamesFamily.set(f)).catch(() => {});
    } catch {
      this.qcfFailed.update((s) => new Set(s).add(p));
      if (this.page() === p && !this.printOfflineToast) {
        this.printOfflineToast = true;
        void this.toast('mushaf.printOffline');
      }
    }
  }

  private saveView(): Promise<void> {
    return Preferences.set({ key: VIEW_PREFS, value: JSON.stringify({ theme: this.theme(), scale: this.quranScale(), view: this.madinahView() }) });
  }

  reciterName(id: string): string {
    const r = RECITERS.find((x) => x.id === id);
    return r ? (this.lang() === 'ar' ? r.nameAr : r.nameEn) : '';
  }

  repeatLabel(r: RepeatMode): string {
    if (r === 0) return '∞';
    return `×${r}`;
  }

  async download(): Promise<void> {
    const sura = this.blocks()[0]?.ayah.sura;
    if (!sura) return;
    const ok = await this.recitation.downloadSura(sura);
    await this.toast(ok ? 'mushaf.downloaded' : 'mushaf.downloadFailed');
  }

  private async toast(key: string): Promise<void> {
    const t = await this.toasts.create({ message: this.translate.instant(key), duration: 1600, position: 'bottom' });
    await t.present();
  }
}

function clampPage(p: number, pages = TOTAL_PAGES): number {
  return Number.isFinite(p) ? Math.min(pages, Math.max(1, Math.round(p))) : 1;
}
