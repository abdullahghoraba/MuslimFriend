import { Component, inject, signal, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { AudioCatalogService } from '../../core/audio/audio-catalog.service';
import { QuranService } from '../../core/quran/quran.service';
import { FinderPick, QuranFinderComponent } from './quran-finder.component';

/** The Quran tab's search: ayat, suras, a reference («البقرة 255», 2:255), a page, or a reciter (quran-finder). */
@Component({
  selector: 'app-quran-search',
  imports: [TranslatePipe, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, QuranFinderComponent],
  templateUrl: './quran-search.page.html',
  styleUrl: './quran-search.page.scss',
})
export class QuranSearchPage {
  private readonly quran = inject(QuranService);
  private readonly catalog = inject(AudioCatalogService);
  private readonly router = inject(Router);
  readonly finder = viewChild(QuranFinderComponent);
  readonly failed = signal(false);

  ionViewWillEnter(): void {
    this.quran.load().catch(() => this.failed.set(true));
    // The reciters' names are a small file in the app; a failure only hides the reciter results.
    this.catalog.load().catch(() => undefined);
  }

  ionViewDidEnter(): void {
    this.finder()?.focus();
  }

  open(p: FinderPick): void {
    if (p.kind === 'reciter') void this.router.navigate(['/listen', p.reciter.id]);
    else if (p.kind === 'page') void this.router.navigate(['/mushaf', p.page]);
    else void this.router.navigate(['/mushaf', this.quran.pageOf(p.ref)], { queryParams: p.ref });
  }
}
