import { AYAH_ACTIONS, normalizeAyahOrder } from './ayah-actions.service';

describe('normalizeAyahOrder', () => {
  it('keeps the saved order, drops unknown ids and adds actions missing from an older save at the end', () => {
    const order = normalizeAyahOrder(['words', 'bogus', 'tafsir', 'words', 42]);
    expect(order.slice(0, 2)).toEqual(['words', 'tafsir']);
    expect(order).toHaveLength(AYAH_ACTIONS.length);
    expect(new Set(order).size).toBe(AYAH_ACTIONS.length);
    expect(order[2]).toBe('listen');
  });

  it('gives the default order for an empty save', () => {
    expect(normalizeAyahOrder([])).toEqual(AYAH_ACTIONS.map((a) => a.id));
  });
});
