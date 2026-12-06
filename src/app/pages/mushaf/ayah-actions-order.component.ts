import { Component, inject } from '@angular/core';
import {
  IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonItem, IonLabel, IonList, IonReorder, IonReorderGroup, IonTitle,
  IonToolbar, ModalController, ReorderEndCustomEvent,
} from '@ionic/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { AYAH_ACTIONS_SHOWN, AyahAction, AyahActionsService } from '../../core/services/ayah-actions.service';

/**
 * «ترتيب أزرار الآية»: the reader drags the ayah's actions into the order they use them. The first ones show at once
 * when an ayah is tapped, the others under «المزيد».
 */
@Component({
  selector: 'app-ayah-actions-order',
  standalone: true,
  imports: [TranslatePipe, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonList, IonItem, IonLabel, IonIcon, IonReorderGroup, IonReorder],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'mushaf.orderActions' | translate }}</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="close()">{{ 'common.done' | translate }}</ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <p class="hint">{{ 'mushaf.orderActionsHint' | translate: { n: shown } }}</p>
      <ion-list inset>
        <ion-reorder-group [disabled]="false" (ionReorderEnd)="onReorder($event)">
          @for (a of actions.actions(); track a.id; let i = $index) {
            <ion-item [class.first]="i < shown">
              <span slot="start" class="num" aria-hidden="true">{{ i + 1 }}</span>
              <ion-icon slot="start" [name]="a.icon" aria-hidden="true" />
              <ion-label>
                {{ a.label | translate }}
                @if (i === shown - 1) { <p class="where">{{ 'mushaf.orderActionsShownEnd' | translate }}</p> }
              </ion-label>
              <ion-reorder slot="end" />
            </ion-item>
          }
        </ion-reorder-group>
      </ion-list>
      @if (!actions.isDefault()) {
        <ion-button expand="block" fill="clear" (click)="actions.reset()">{{ 'mushaf.orderActionsReset' | translate }}</ion-button>
      }
    </ion-content>
  `,
  styles: `
    .hint { margin: 0 4px 4px; color: var(--app-muted); font-size: 0.9rem; line-height: 1.5; }
    .num {
      display: inline-grid; place-items: center; width: 24px; height: 24px; margin-inline-end: 4px; border-radius: 50%;
      font-size: 0.75rem; font-weight: 700; color: var(--app-muted); background: var(--app-surface-strong, rgba(127, 127, 127, 0.12));
    }
    ion-item.first .num { color: #fff; background: var(--ion-color-primary); }
    ion-item.first ion-icon { color: var(--ion-color-primary); }
    ion-item ion-icon[slot='start'] { margin-inline-end: 14px; }
    .where { color: var(--ion-color-primary) !important; font-size: 0.78rem !important; }
  `,
})
export class AyahActionsOrderComponent {
  readonly actions = inject(AyahActionsService);
  private readonly modals = inject(ModalController);
  readonly shown = AYAH_ACTIONS_SHOWN;

  async onReorder(event: ReorderEndCustomEvent): Promise<void> {
    const order = event.detail.complete([...this.actions.actions()]) as AyahAction[];
    await this.actions.set(order.map((a) => a.id));
  }

  close(): void {
    void this.modals.dismiss();
  }
}
