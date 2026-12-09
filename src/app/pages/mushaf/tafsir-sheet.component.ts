import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import {
  IonButton, IonButtons, IonContent, IonFooter, IonHeader, IonIcon, IonSearchbar, IonSpinner, IonTitle, IonToolbar, ModalController, NavController,
} from '@ionic/angular';
import { Preferences } from '@capacitor/preferences';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AyahRef, TAFSIR_IDS, TafsirId, splitBasmala } from '../../core/quran/quran-utils';
import { searchMatches } from '../../core/util/search';
import { QuranService } from '../../core/quran/quran.service';
import { RemoteTafsir, TafsirLibraryService, tafsirName, translationFor } from '../../core/quran/tafsir-library.service';
import { isRtl } from '../../core/models';
import { SettingsService } from '../../core/services/settings.service';
import { ShareService } from '../../core/services/share.service';
import { SuraIntroSheetComponent } from './sura-intro-sheet.component';

const TAFSIR_PREF = 'tafsirChoice';
/** The tafsirs chosen lately (newest first): they get a chip of their own. */
const RECENT_PREF = 'tafsirRecent';
/** The bundled 'muyassar' or a downloadable one ('r14', 'r91', ...). */
type Source = TafsirId | `r${number}`;

/**
 * Tafsir / translation for one ayah, with next/previous ayah navigation. Opened as a sheet modal (openTafsirSheet).
 * One row of chips for the tafsirs at hand (al-Muyassar, the translation, those read lately or kept on the phone),
 * and «كل التفاسير» for the whole library, searchable.
 */
@Component({
  selector: 'app-tafsir-sheet',
  imports: [TranslatePipe, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent, IonFooter, IonSpinner, IonSearchbar],
  template: `
    <ion-header class="ts-header">
      <ion-toolbar>
        <ion-title>{{ title() }}</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="close()" [attr.aria-label]="'common.close' | translate">
            <ion-icon slot="icon-only" name="close-outline" aria-hidden="true" />
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
      <div class="sources" role="radiogroup" [attr.aria-label]="'tafsirLib.choose' | translate">
        @for (c of chips(); track c.value) {
          <button type="button" class="src" role="radio" [class.on]="!picking() && c.value === source()" [attr.aria-checked]="c.value === source()"
                  (click)="pick(c.value)">{{ c.label }}</button>
        }
        <button type="button" class="src all" [class.on]="picking()" [attr.aria-expanded]="picking()" (click)="picking.set(!picking())">
          <ion-icon name="library-outline" aria-hidden="true" />{{ 'tafsirLib.allTafsirs' | translate }}
        </button>
      </div>
    </ion-header>
    <ion-content>
      @if (picking()) {
        <div class="picker">
          <ion-searchbar [value]="filter()" (ionInput)="filter.set($event.detail.value ?? '')" [placeholder]="'tafsirLib.searchTafsirs' | translate" />
          @for (g of groups(); track g.key) {
            <h3>{{ g.key | translate }}</h3>
            <ul>
              @for (t of g.items; track t.value) {
                <li>
                  <button type="button" [class.on]="t.value === source()" (click)="pick(t.value)">
                    <span class="name">{{ t.label }}</span>
                    <small>{{ t.note }}</small>
                    @if (t.value === source()) { <ion-icon name="checkmark" aria-hidden="true" /> }
                  </button>
                </li>
              }
            </ul>
          } @empty { <p class="none">{{ 'quran.noResults' | translate }}</p> }
          <ion-button fill="clear" expand="block" (click)="openLibrary()"><ion-icon slot="start" name="cloud-download-outline" aria-hidden="true" />{{ 'tafsirLib.openLibrary' | translate }}</ion-button>
        </div>
      } @else {
        <article class="body">
          <div class="ayah-card">
            <p class="quran-text ayah">{{ ayahText() }} <span class="num">﴿{{ num() }}﴾</span></p>
          </div>
          <div class="which">
            <strong>{{ sourceTitle() }}</strong>
            @if (introHere()) {
              <ion-button size="small" fill="outline" (click)="openIntro()">{{ 'tafsirLib.introOf' | translate: { name: suraName() } }}</ion-button>
            }
          </div>
          @if (loading()) {
            <div class="wait"><ion-spinner /></div>
          } @else if (unavailable()) {
            <div class="offline">
              <ion-icon name="cloud-download-outline" aria-hidden="true" />
              <p>{{ 'tafsirLib.offlineMissing' | translate }}</p>
              <ion-button size="small" (click)="openLibrary()">{{ 'tafsirLib.openLibrary' | translate }}</ion-button>
            </div>
          } @else {
            @if (covered()) { <p class="covered">{{ 'tafsirLib.covered' | translate }}</p> }
            <p class="tafsir" [attr.dir]="rtl() ? 'rtl' : 'ltr'" [attr.lang]="textLang()">{{ text() }}</p>
          }
          <p class="source">{{ sourceBy() }}</p>
        </article>
      }
    </ion-content>
    @if (!picking()) {
      <ion-footer>
        <div class="nav">
          <ion-button fill="clear" (click)="step(-1)" [disabled]="index() === 0">
            <ion-icon slot="start" name="chevron-back" aria-hidden="true" />
            {{ 'mushaf.prevAyah' | translate }}
          </ion-button>
          <span class="tools">
            <ion-button fill="clear" (click)="copy()" [disabled]="!text()" [attr.aria-label]="'common.copy' | translate">
              <ion-icon slot="icon-only" [name]="copied() ? 'checkmark' : 'copy-outline'" aria-hidden="true" />
            </ion-button>
            <ion-button fill="clear" (click)="share()" [disabled]="!text()" [attr.aria-label]="'common.share' | translate">
              <ion-icon slot="icon-only" name="share-social-outline" aria-hidden="true" />
            </ion-button>
          </span>
          <ion-button fill="clear" (click)="step(1)" [disabled]="index() === 6235">
            {{ 'mushaf.nextAyah' | translate }}
            <ion-icon slot="end" name="chevron-forward" aria-hidden="true" />
          </ion-button>
        </div>
      </ion-footer>
    }
  `,
  styles: `
    .sources { display: flex; gap: 8px; overflow-x: auto; padding: 4px 12px 10px; scrollbar-width: none; background: var(--ion-toolbar-background, var(--ion-background-color)); }
    .sources::-webkit-scrollbar { display: none; }
    .src {
      flex: 0 0 auto; display: inline-flex; align-items: center; gap: 6px; padding: 8px 14px; border-radius: 999px; font: inherit; font-size: 0.88rem;
      color: var(--ion-text-color); background: var(--app-surface); border: 1px solid var(--app-border); cursor: pointer; white-space: nowrap;
    }
    .src.on { color: #fff; background: var(--ion-color-primary); border-color: var(--ion-color-primary); }
    .src.all ion-icon { font-size: 1.05rem; }
    .body { max-width: 760px; margin: 0 auto; padding: 14px 16px 24px; }
    .ayah-card { padding: 10px 14px; border-radius: 16px; background: var(--app-surface); border: 1px solid var(--app-border); }
    .ayah { font-size: calc(1.45rem * var(--quran-font-scale, 1)); line-height: 2.1; text-align: center; margin: 0; }
    .num { color: var(--ion-color-secondary); }
    .which { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin: 16px 2px 4px; }
    .which strong { color: var(--ion-color-primary); font-size: 0.95rem; }
    .which ion-button { margin: 0; }
    .tafsir { font-size: calc(1.05rem * var(--dhikr-font-scale, 1)); line-height: 2; white-space: pre-line; margin: 6px 2px 0; }
    .tafsir[dir='rtl'] { font-family: 'Amiri', serif; font-size: calc(1.22rem * var(--dhikr-font-scale, 1)); text-align: justify; }
    .covered, .source { font-size: 0.8rem; color: var(--app-muted); }
    .source { margin-top: 18px; padding-top: 10px; border-top: 1px solid var(--app-border); }
    .wait { display: grid; place-items: center; padding: 32px 0; }
    .offline { text-align: center; color: var(--app-muted); padding: 20px 8px; }
    .offline ion-icon { font-size: 2rem; color: var(--ion-color-primary); }
    .picker { max-width: 760px; margin: 0 auto; padding: 4px 12px 24px; }
    .picker h3 { margin: 16px 6px 6px; font-size: 0.85rem; color: var(--app-muted); font-weight: 700; }
    .picker ul { list-style: none; margin: 0; padding: 0; border-radius: 16px; overflow: hidden; background: var(--app-surface); border: 1px solid var(--app-border); }
    .picker li + li { border-top: 1px solid var(--app-border); }
    .picker li button {
      display: grid; grid-template-columns: 1fr auto; align-items: center; column-gap: 8px; width: 100%; padding: 12px 16px; text-align: start;
      font: inherit; color: var(--ion-text-color); background: none; border: 0; cursor: pointer;
    }
    .picker li button.on { background: color-mix(in srgb, var(--ion-color-primary) 10%, transparent); }
    .picker .name { font-weight: 600; }
    .picker small { grid-column: 1; color: var(--app-muted); font-size: 0.78rem; margin-top: 2px; }
    .picker ion-icon { grid-column: 2; grid-row: 1 / span 2; color: var(--ion-color-primary); font-size: 1.3rem; }
    .none { text-align: center; color: var(--app-muted); }
    /* Three columns whose labels wrap: with large text the arrows never ride over the tools. */
    .nav { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: center; gap: 4px; padding: 2px 4px var(--ion-safe-area-bottom, 0px); background: var(--ion-background-color); border-top: 1px solid var(--app-border); }
    .nav > ion-button { margin: 0; height: auto; min-height: 44px; white-space: normal; }
    .nav ion-button::part(native) { white-space: normal; }
    .nav > ion-button:first-child { justify-self: start; }
    .nav > ion-button:last-child { justify-self: end; text-align: end; }
    .tools { display: inline-flex; }
  `,
})
export class TafsirSheetComponent implements OnInit {
  readonly ayahRef = input.required<AyahRef>();

  private readonly quran = inject(QuranService);
  private readonly library = inject(TafsirLibraryService);
  private readonly settings = inject(SettingsService);
  private readonly modalCtrl = inject(ModalController);
  private readonly nav = inject(NavController);
  private readonly share$ = inject(ShareService);
  private readonly i18n = inject(TranslateService);

  readonly ids = TAFSIR_IDS;
  readonly remote = this.library.all;
  readonly index = signal(0);
  readonly source = signal<Source>('muyassar');
  /** «كل التفاسير»: the library's list instead of the text. */
  readonly picking = signal(false);
  readonly filter = signal('');
  readonly copied = signal(false);
  private readonly recent = signal<string[]>([]);
  readonly text = signal('');
  readonly covered = signal(false);
  readonly unavailable = signal(false);
  readonly loading = signal(true);

  readonly lang = computed(() => this.settings.settings().language);
  readonly isRemote = computed(() => this.source().startsWith('r'));
  readonly remoteInfo = computed(() => (this.isRemote() ? this.library.find(Number(this.source().slice(1))) : undefined));
  readonly textLang = computed(() => (this.isRemote() ? this.remoteInfo()?.lang : 'ar') ?? 'ar');
  readonly rtl = computed(() => isRtl(this.textLang()));
  /** The translation of the meanings in the app language (English for Arabic). */
  readonly translation = computed(() => translationFor(this.lang()));
  readonly isTranslation = computed(() => this.remoteInfo()?.kind === 'translation');
  readonly ref = computed(() => this.quran.ayahAt(this.index()));
  readonly ayahText = computed(() => splitBasmala(this.ref(), this.ref().text).text);
  readonly num = computed(() => String(this.ref().aya));
  /** At a sura's first ayah, a tafsir with an introduction for the sura offers it («مقدمة سورة …»). */
  readonly introHere = computed(() => this.ref().aya === 1 && !!this.remoteInfo()?.introSuras?.includes(this.ref().sura));
  readonly suraName = computed(() => {
    const s = this.quran.sura(this.ref().sura);
    return this.lang() === 'ar' ? s.name : s.tname;
  });
  readonly title = computed(() => {
    const r = this.ref();
    const s = this.quran.sura(r.sura);
    return this.lang() === 'ar' ? `${s.name} · ${r.aya}` : `${s.tname} ${r.sura}:${r.aya}`;
  });
  readonly sourceBy = computed(() => {
    const r = this.remoteInfo();
    if (r?.imported) return `${this.lang() === 'ar' ? r.nameAr : r.nameEn} · ${r.source || (this.lang() === 'ar' ? 'ملف مستورد' : 'Imported file')}`;
    if (r) return `${this.remoteName(r)} · ${r.provider === 'spa5k' ? 'QUL (Tarteel)' : r.provider === 'archive' ? 'Internet Archive' : 'quran.com'}`;
    return `${this.quran.meta.sources.tafsir[this.source() as TafsirId].by} · tanzil.net`;
  });

  async ngOnInit(): Promise<void> {
    await this.library.loadImported();
    void this.library.refreshCounts().catch(() => undefined);
    try {
      const list = JSON.parse((await Preferences.get({ key: RECENT_PREF })).value ?? '[]');
      if (Array.isArray(list)) this.recent.set(list.filter((x): x is string => typeof x === 'string'));
    } catch {
      /* none yet */
    }
    const { value } = await Preferences.get({ key: TAFSIR_PREF });
    if (value && (isBundled(value) || this.library.find(Number(value.slice(1))))) this.source.set(value as Source);
    // Readers of another language start with the meaning in their own language.
    else if (this.lang() !== 'ar') this.source.set(('r' + this.translation().apiId) as Source);
    this.index.set(this.quran.ayah(this.ayahRef()).index);
    await this.loadText();
  }

  /** A tafsir's name, or for a translation its language and translator ("Français — Muhammad Hamidullah"). */
  remoteName(t: RemoteTafsir): string {
    return tafsirName(t, this.lang());
  }

  sourceName(id: TafsirId): string {
    const s = this.quran.meta.sources.tafsir[id];
    return this.lang() === 'ar' ? s.nameAr : s.nameEn;
  }

  /** A source's name for its chip and the list. */
  private label(value: string): string {
    if (isBundled(value)) return this.sourceName(value);
    const t = this.library.find(Number(value.slice(1)));
    return t ? this.remoteName(t) : value;
  }

  /** The chips: al-Muyassar, the translation in the reader's language, then the tafsirs read lately or kept offline. */
  readonly chips = computed(() => {
    const offline = this.library.offlineCounts();
    const own = (v: string) => !!this.library.find(Number(v.slice(1)))?.imported;
    const values: string[] = [...this.ids, 'r' + this.translation().apiId];
    const add = (v: string) => !values.includes(v) && this.library.find(Number(v.slice(1))) && values.push(v);
    // Those read lately and those kept on the phone; a tafsir from a file (or built into this copy) comes last.
    this.recent().filter((v) => !own(v)).forEach(add);
    if (!values.includes(this.source()) && !own(this.source())) values.push(this.source());
    this.library.all().filter((t) => !t.imported && (offline[t.apiId] ?? 0) > 0).forEach((t) => add('r' + t.apiId));
    values.splice(8);
    this.library.all().filter((t) => t.imported).forEach((t) => add('r' + t.apiId));
    return values.map((value) => ({ value, label: value === 'r' + this.translation().apiId ? this.i18n.instant('tafsirLib.translation') : this.label(value) }));
  });

  /** The whole library for «كل التفاسير», in groups, filtered by the search. */
  readonly groups = computed(() => {
    const q = this.filter();
    const offline = this.library.offlineCounts();
    const kept = (t: RemoteTafsir) => offline[t.apiId] ?? 0;
    const item = (t: RemoteTafsir) => ({
      value: 'r' + t.apiId,
      label: this.remoteName(t),
      note: t.imported
        ? this.i18n.instant('tafsirLib.importedFile')
        : kept(t) >= 114
          ? this.i18n.instant('tafsirLib.alwaysOffline')
          : kept(t) > 0
            ? this.i18n.instant('tafsirLib.offlineCount', { n: kept(t), total: 114 })
            : `${t.sizeMb} ${this.i18n.instant('common.mb')}`,
      match: searchMatches(q, t.nameAr, t.nameEn, t.by, t.lang),
    });
    const bundled = this.ids.map((id) => ({ value: id as string, label: this.sourceName(id), note: this.i18n.instant('tafsirLib.alwaysOffline'), match: searchMatches(q, this.quran.meta.sources.tafsir[id].nameAr, this.quran.meta.sources.tafsir[id].nameEn) }));
    const all = this.library.all();
    const groups = [
      { key: 'tafsirLib.groupArabic', items: [...bundled, ...all.filter((t) => t.kind !== 'translation' && t.lang === 'ar').map(item)] },
      { key: 'tafsirLib.groupOther', items: all.filter((t) => t.kind !== 'translation' && t.lang !== 'ar').map(item) },
      { key: 'tafsirLib.translations', items: all.filter((t) => t.kind === 'translation').map(item) },
    ];
    // The reader's own language first among the translations.
    groups[2].items.sort((x, y) => Number(y.value === 'r' + this.translation().apiId) - Number(x.value === 'r' + this.translation().apiId));
    return groups.map((g) => ({ ...g, items: g.items.filter((x) => x.match) })).filter((g) => g.items.length);
  });

  /** The name of what is shown, above the text. */
  readonly sourceTitle = computed(() => this.label(this.source()));

  async pick(value: string): Promise<void> {
    this.picking.set(false);
    this.filter.set('');
    await this.setSource(value);
  }

  async copy(): Promise<void> {
    const r = this.ref();
    const body = `${this.ayahText()} ﴿${this.num()}﴾\n[${this.quran.sura(r.sura).name}: ${r.aya}]\n\n${this.sourceTitle()}:\n${this.text()}`;
    await navigator.clipboard.writeText(body).catch(() => undefined);
    this.copied.set(true);
    setTimeout(() => this.copied.set(false), 1500);
  }

  async setSource(value: unknown): Promise<void> {
    if (typeof value !== 'string' || !(isBundled(value) || this.library.find(Number(value.slice(1))))) return;
    this.source.set(value as Source);
    await Preferences.set({ key: TAFSIR_PREF, value });
    if (!isBundled(value)) {
      this.recent.update((list) => [value, ...list.filter((x) => x !== value)].slice(0, 5));
      await Preferences.set({ key: RECENT_PREF, value: JSON.stringify(this.recent()) });
    }
    await this.loadText();
  }

  async step(delta: number): Promise<void> {
    this.index.update((i) => Math.min(6235, Math.max(0, i + delta)));
    await this.loadText();
  }

  private async loadText(): Promise<void> {
    this.loading.set(true);
    this.unavailable.set(false);
    this.covered.set(false);
    try {
      const src = this.source();
      if (src.startsWith('r')) {
        const r = this.ref();
        const result = await this.library.ayah(Number(src.slice(1)), r.sura, r.aya);
        this.text.set(result.text);
        this.covered.set(result.covered);
      } else {
        this.text.set(await this.quran.tafsir(src as TafsirId, this.ref()));
      }
    } catch {
      this.text.set('');
      this.unavailable.set(true);
    } finally {
      this.loading.set(false);
    }
  }

  async openIntro(): Promise<void> {
    const modal = await this.modalCtrl.create({
      component: SuraIntroSheetComponent,
      componentProps: { sura: this.ref().sura },
      breakpoints: [0, 0.5, 1],
      initialBreakpoint: 1,
    });
    await modal.present();
  }

  async openLibrary(): Promise<void> {
    await this.close();
    void this.nav.navigateForward('/tafsir-library');
  }

  async share(): Promise<void> {
    const r = this.ref();
    const name = this.isRemote() ? (this.lang() === 'ar' ? this.remoteInfo()?.nameAr : this.remoteInfo()?.nameEn) : this.sourceName(this.source() as TafsirId);
    const body = `${this.ayahText()} ﴿${this.num()}﴾\n[${this.quran.sura(r.sura).name}: ${r.aya}]\n\n${name}:\n${this.text()}`;
    await this.share$.shareText(this.title(), body);
  }

  close(): Promise<boolean> {
    return this.modalCtrl.dismiss();
  }
}

function isBundled(v: string): v is TafsirId {
  return (TAFSIR_IDS as string[]).includes(v);
}

/**
 * Opens the tafsir of [ref] as a sheet. The sheet's content scrolls at any height (expandToScroll off), so the
 * previous / next ayah bar stays in sight at the bottom instead of falling under the screen's edge.
 */
export async function openTafsirSheet(modals: ModalController, ref: AyahRef): Promise<void> {
  const modal = await modals.create({
    component: TafsirSheetComponent,
    componentProps: { ayahRef: ref },
    breakpoints: [0, 0.75, 1],
    initialBreakpoint: 0.75,
    expandToScroll: false,
    cssClass: 'tafsir-modal',
  });
  await modal.present();
}
