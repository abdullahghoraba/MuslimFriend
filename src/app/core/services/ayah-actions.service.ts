import { Injectable, computed, signal } from '@angular/core';
import { Preferences } from '@capacitor/preferences';

/** What can be done with a tapped ayah in the mushaf. */
export type AyahActionId =
  | 'tafsir' | 'listen' | 'highlight' | 'copy' | 'share' | 'words' | 'repeat'
  | 'bookmark' | 'readingMark' | 'star' | 'note' | 'hifz' | 'tasmee';

export interface AyahAction {
  id: AyahActionId;
  icon: string;
  label: string;
}

/** Every action, in the order the app first shows them. */
export const AYAH_ACTIONS: readonly AyahAction[] = [
  { id: 'tafsir', icon: 'book-outline', label: 'mushaf.tafsir' },
  { id: 'listen', icon: 'play', label: 'mushaf.listen' },
  { id: 'highlight', icon: 'color-palette-outline', label: 'mushaf.highlight' },
  { id: 'copy', icon: 'copy-outline', label: 'mushaf.copy' },
  { id: 'share', icon: 'share-social-outline', label: 'common.share' },
  { id: 'words', icon: 'language-outline', label: 'mushaf.wordByWord' },
  { id: 'repeat', icon: 'repeat-outline', label: 'mushaf.repeatAction' },
  { id: 'bookmark', icon: 'bookmark-outline', label: 'mushaf.bookmark' },
  { id: 'readingMark', icon: 'bookmark', label: 'mushaf.readingMark' },
  { id: 'star', icon: 'star-outline', label: 'mushaf.star' },
  { id: 'note', icon: 'document-text-outline', label: 'mushaf.note' },
  { id: 'hifz', icon: 'school-outline', label: 'mushaf.hifz' },
  { id: 'tasmee', icon: 'ear-outline', label: 'tasmee.short' },
];

/** How many actions show at once when an ayah is tapped; the others are under «المزيد». */
export const AYAH_ACTIONS_SHOWN = 5;

const KEY = 'ayahActionsOrder';
const byId = new Map(AYAH_ACTIONS.map((a) => [a.id, a]));

/** A saved order, made whole: unknown ids dropped, actions added since kept at the end. */
export function normalizeAyahOrder(ids: readonly unknown[]): AyahActionId[] {
  const seen = new Set<AyahActionId>();
  for (const id of ids) if (typeof id === 'string' && byId.has(id as AyahActionId)) seen.add(id as AyahActionId);
  for (const a of AYAH_ACTIONS) seen.add(a.id);
  return [...seen];
}

/** The order of the ayah's actions, as the reader arranged them («ترتيب الأزرار»). */
@Injectable({ providedIn: 'root' })
export class AyahActionsService {
  private readonly order = signal<AyahActionId[]>(AYAH_ACTIONS.map((a) => a.id));
  private loaded?: Promise<void>;

  readonly actions = computed(() => this.order().map((id) => byId.get(id)!));
  readonly shown = computed(() => this.actions().slice(0, AYAH_ACTIONS_SHOWN));
  readonly more = computed(() => this.actions().slice(AYAH_ACTIONS_SHOWN));
  readonly isDefault = computed(() => this.order().every((id, i) => id === AYAH_ACTIONS[i].id));

  load(): Promise<void> {
    return (this.loaded ??= (async () => {
      try {
        const { value } = await Preferences.get({ key: KEY });
        if (value) this.order.set(normalizeAyahOrder(JSON.parse(value)));
      } catch {
        /* the default order */
      }
    })());
  }

  async set(ids: readonly AyahActionId[]): Promise<void> {
    const order = normalizeAyahOrder(ids);
    this.order.set(order);
    await Preferences.set({ key: KEY, value: JSON.stringify(order) });
  }

  async reset(): Promise<void> {
    this.order.set(AYAH_ACTIONS.map((a) => a.id));
    await Preferences.remove({ key: KEY });
  }
}
