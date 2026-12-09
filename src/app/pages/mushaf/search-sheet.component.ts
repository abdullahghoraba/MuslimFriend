import { AfterViewInit, Component, inject, viewChild } from '@angular/core';
import { IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonTitle, IonToolbar, ModalController } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { FinderPick, QuranFinderComponent } from '../quran-search/quran-finder.component';

/** The mushaf's search button: the Quran search over the page; the ayah or page chosen is opened in the mushaf. */
@Component({
  selector: 'app-search-sheet',
  imports: [TranslatePipe, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent, QuranFinderComponent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'quran.search' | translate }}</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="close()" [attr.aria-label]="'common.close' | translate">
            <ion-icon slot="icon-only" name="close-outline" aria-hidden="true" />
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <app-quran-finder (picked)="pick($event)" />
    </ion-content>
  `,
})
export class SearchSheetComponent implements AfterViewInit {
  private readonly modals = inject(ModalController);
  readonly finder = viewChild(QuranFinderComponent);

  ngAfterViewInit(): void {
    // Once the sheet has slid up (the keyboard does not open for a field still moving).
    setTimeout(() => this.finder()?.focus(), 250);
  }

  pick(p: FinderPick): void {
    void this.modals.dismiss(p, 'pick');
  }

  close(): void {
    void this.modals.dismiss();
  }
}
