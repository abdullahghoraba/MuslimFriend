import { Component, inject } from '@angular/core';
import { IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonTitle, IonToolbar, NavController } from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { PlaylistsService } from '../../core/audio/playlists.service';
import { TrackActionsService } from '../../shared/audio/track-actions.service';
import { TrackArtComponent } from '../../shared/audio/track-art.component';

/** The user's playlists: open one, or make a new one. */
@Component({
  selector: 'app-playlists',
  imports: [TranslatePipe, TrackArtComponent, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonButton, IonContent, IonIcon],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start">
          <ion-back-button defaultHref="/audio" [text]="''" [attr.aria-label]="'common.back' | translate" />
        </ion-buttons>
        <ion-title>{{ 'audio.playlists' | translate }}</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="create()" [attr.aria-label]="'audio.newPlaylist' | translate">
            <ion-icon slot="icon-only" name="add-outline" aria-hidden="true" />
          </ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <main>
        <button type="button" class="card row new" (click)="create()">
          <span class="plus"><ion-icon name="add-outline" aria-hidden="true" /></span>
          <strong>{{ 'audio.newPlaylist' | translate }}</strong>
        </button>
        @for (p of lists.playlists(); track p.id) {
          <button type="button" class="card row" (click)="open(p.id)">
            <app-track-art art="playlist" [name]="p.name" />
            <span class="body"><strong dir="auto">{{ p.name }}</strong><small>{{ 'audio.count' | translate: { n: p.tracks.length } }}</small></span>
            <ion-icon class="chev" name="chevron-forward" aria-hidden="true" />
          </button>
        } @empty {
          <p class="hint">{{ 'audio.empty.playlists' | translate }}</p>
        }
      </main>
    </ion-content>
  `,
  styleUrl: './audio.scss',
  styles: `
    .row { width: 100%; display: flex; align-items: center; gap: 12px; padding: 8px; margin-bottom: 8px; color: var(--ion-text-color); font: inherit; text-align: start; }
    app-track-art { --art-size: 52px; --art-radius: 10px; }
    .plus { width: 52px; height: 52px; display: grid; place-items: center; border-radius: 10px; border: 1px dashed var(--ion-color-primary); color: var(--ion-color-primary); font-size: 26px; }
    .new strong { color: var(--ion-color-primary); }
    .body { flex: 1; min-width: 0; display: flex; flex-direction: column; }
    .body strong { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .body small { color: var(--app-muted); font-size: 0.78rem; }
    .chev { color: var(--app-muted); }
  `,
})
export class PlaylistsPage {
  readonly lists = inject(PlaylistsService);
  private readonly actions = inject(TrackActionsService);
  private readonly nav = inject(NavController);

  ionViewWillEnter(): void {
    void this.lists.load();
  }

  open(id: string): void {
    void this.nav.navigateForward('/audio/list/' + id);
  }

  async create(): Promise<void> {
    const id = await this.actions.newPlaylist();
    if (id) this.open(id);
  }
}
