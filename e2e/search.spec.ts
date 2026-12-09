import { test, expect, Page } from '@playwright/test';
import ar from '../public/assets/i18n/ar.json';

async function onboard(page: Page) {
  await page.goto('/');
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: ar.onboarding.next, exact: true }).click();
  await page.getByRole('button', { name: ar.onboarding.skip, exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
}

async function search(page: Page, text: string) {
  const input = page.locator('ion-searchbar input');
  await input.fill(text);
}

test('the Quran search goes to a sura and ayah, and lists the ayat with a word, the word itself first', async ({ page }) => {
  await onboard(page);
  await page.goto('/quran-search');
  await search(page, 'المنشاوي');
  await expect(page.locator('h2.section', { hasText: ar.quran.reciters })).toBeVisible();
  await expect(page.locator('button.row', { hasText: 'المنشاوي' }).first()).toBeVisible();

  // A sura's name with an ayah number: one tap (or Enter) goes there.
  await search(page, 'البقرة 255');
  await expect(page.locator('button.jump')).toContainText('البقرة');
  await page.locator('ion-searchbar input').press('Enter');
  await expect(page).toHaveURL(/\/mushaf\/42\?.*sura=2.*aya=255/);
  await page.goBack();

  await search(page, 'البقره');
  await expect(page.locator('button.jump')).toContainText('البقرة');

  // A word: «عِلْم» before «ٱلْعَـٰلَمِين» (its letters without the alif), and no reciter for «المصحف المعلم».
  await search(page, 'علم');
  await expect(page.locator('button.hit').first()).toBeVisible();
  await expect(page.locator('h2.section', { hasText: ar.quran.reciters })).toHaveCount(0);
  const first = await page.locator('button.hit .verse').first().innerText();
  expect(first).not.toContain('ٱلْعَـٰلَمِينَ');
  await page.screenshot({ path: 'test-results/search-word.png' });

  // No ayah has these words in this order, but some have them all.
  await search(page, 'بالصبر الصلاة استعينوا');
  await expect(page.locator('button.hit').first()).toBeVisible();
});

test('Listen finds a reciter however the name is spelled, and by recording', async ({ page }) => {
  await onboard(page);
  await page.goto('/listen');
  await search(page, 'عبد الباسط');
  await expect(page.locator('.row', { hasText: 'عبدالباسط' }).first()).toBeVisible();
  await search(page, 'الحصري ورش');
  await expect(page.locator('.row', { hasText: 'الحصري' }).first()).toBeVisible();
  await expect(page.locator('.row', { hasText: 'المنشاوي' })).toHaveCount(0);
  // Reciters taken out of the app (their recordings and radios too).
  for (const name of ['العفاسي', 'Alafasy', 'السديس', 'Sudais']) {
    await search(page, name);
    await expect(page.locator('.row', { hasText: /العفاسي|السديس/ })).toHaveCount(0);
  }
  await search(page, 'الشريم');
  await expect(page.locator('.row', { hasText: 'الشريم' }).first()).toBeVisible();
  await page.screenshot({ path: 'test-results/listen-search.png' });
});
