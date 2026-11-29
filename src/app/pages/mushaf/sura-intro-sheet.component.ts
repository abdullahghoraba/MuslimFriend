import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import {
  IonButton,
  IonButtons,
  IonContent,
  IonHeader,
  IonIcon,
  IonSelect,
  IonSelectOption,
  IonSpinner,
  IonTitle,
  IonToolbar,
  ModalController,
} from '@ionic/angular';
import { Preferences } from '@capacitor/preferences';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { QuranService } from '../../core/quran/quran.service';
import { RemoteTafsir, TafsirLibraryService, tafsirName } from '../../core/quran/tafsir-library.service';
import { SettingsService } from '../../core/services/settings.service';
import { ShareService } from '../../core/services/share.service';

const TAFSIR_PREF = 'tafsirChoice';

/** A sura's introduction («مقدمة») from a tafsir that has one (في ظلال القرآن), opened from the sura's title. */
@Component({
  selector: 'app-sura-intro-sheet',
  imports: [TranslatePipe, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent, IonSpinner, IonSelect, IonSelectOption],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ title() }}</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="share()" [disabled]="!text()" [attr.aria-label]="'common.share' | translate">
            <ion-icon slot="icon-only" name="share-social-outline" aria-hidden="true" />
          </ion-button>
          <ion-button (click)="close()" [attr.aria-label]="'common.close' | translate">
            <ion-icon slot="icon-only" name="close-outline" aria-hidden="true" />
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
      @if (sources().length > 1) {
        <ion-toolbar>
          <ion-select [label]="'tafsirLib.choose' | translate" interface="action-sheet" [value]="apiId()" (ionChange)="choose($event.detail.value)">
            @for (t of sources(); track t.apiId) {
              <ion-select-option [value]="t.apiId">{{ name(t) }}</ion-select-option>
            }
          </ion-select>
        </ion-toolbar>
      }
    </ion-header>
    <ion-content class="ion-padding">
      @if (loading()) {
        <ion-spinner />
      } @else {
        <p class="intro" dir="rtl" lang="ar">{{ text() }}</p>
        <p class="source">{{ source() }}</p>
      }
    </ion-content>
  `,
  styles: `
    .intro { font-family: 'Amiri', serif; font-size: calc(1.2rem * var(--dhikr-font-scale, 1)); line-height: 1.9; white-space: pre-line; }
    .source { font-size: 0.8rem; color: var(--app-muted); padding-bottom: var(--ion-safe-area-bottom, 0px); }
  `,
})
export class SuraIntroSheetComponent implements OnInit {
  readonly sura = input.required<number>();

  private readonly quran = inject(QuranService);
  private readonly library = inject(TafsirLibraryService);
  private readonly settings = inject(SettingsService);
  private readonly translate = inject(TranslateService);
  private readonly modalCtrl = inject(ModalController);
  private readonly share$ = inject(ShareService);

  readonly sources = computed(() => this.library.introSources(this.sura()));
  readonly apiId = signal(0);
  readonly text = signal('');
  readonly loading = signal(true);
  readonly title = computed(() => this.translate.instant('tafsirLib.introOf', { name: this.suraName() }));
  readonly source = computed(() => {
    const t = this.sources().find((s) => s.apiId === this.apiId());
    return t ? `${this.name(t)}${t.source ? ' · ' + t.source : ''}` : '';
  });

  async ngOnInit(): Promise<void> {
    await this.library.loadImported();
    const list = this.sources();
    // The tafsir the reader last chose, when it has an introduction for this sura.
    const { value } = await Preferences.get({ key: TAFSIR_PREF });
    const chosen = list.find((t) => 'r' + t.apiId === value) ?? list[0];
    if (chosen) await this.choose(chosen.apiId);
    else this.loading.set(false);
  }

  name(t: RemoteTafsir): string {
    return tafsirName(t, this.settings.settings().language);
  }

  async choose(apiId: unknown): Promise<void> {
    if (typeof apiId !== 'number') return;
    this.apiId.set(apiId);
    this.loading.set(true);
    try {
      this.text.set(await this.library.intro(apiId, this.sura()));
    } finally {
      this.loading.set(false);
    }
  }

  async share(): Promise<void> {
    await this.share$.shareText(this.title(), `${this.title()}\n\n${this.text()}\n\n${this.source()}`);
  }

  close(): Promise<boolean> {
    return this.modalCtrl.dismiss();
  }

  private suraName(): string {
    const s = this.quran.sura(this.sura());
    return this.settings.settings().language === 'ar' ? s.name : s.tname;
  }
}
