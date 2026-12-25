import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { adminUser, mockAuthenticatedApi } from './fixtures';

const fillPasswords = async (page: Page, current: string, next: string, confirmation = next) => {
  await page.getByLabel('Mevcut şifre', { exact: true }).fill(current);
  await page.getByLabel('Yeni şifre', { exact: true }).fill(next);
  await page.getByLabel('Yeni şifre (tekrar)', { exact: true }).fill(confirmation);
};

test('geçici şifre değiştirilmeden portal açılmaz', async ({ page }) => {
  await mockAuthenticatedApi(page);
  let pending = true;
  const requests: unknown[] = [];
  await page.route('**/api/session', route => route.fulfill({ json: { ...adminUser, must_change_password: pending } }));
  await page.route('**/api/change-password', route => {
    requests.push(route.request().postDataJSON());
    pending = false;
    return route.fulfill({ json: { ...adminUser, must_change_password: false } });
  });

  await page.goto('/employee/duyurular');
  await expect(page.getByRole('heading', { name: 'Yeni şifrenizi belirleyin' })).toBeVisible();
  await expect(page.getByRole('navigation')).toHaveCount(0);
  const accessibility = await new AxeBuilder({ page }).analyze();
  expect(accessibility.violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  const submit = page.getByRole('button', { name: 'Şifreyi kaydet ve devam et' });
  await fillPasswords(page, 'gecici-parola', 'yeni-parola-1', 'yeni-parola-2');
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('Yeni şifreler birbiriyle eşleşmiyor.');
  expect(requests).toHaveLength(0);

  await fillPasswords(page, 'gecici-parola', 'yeni-parola-1');
  await submit.click();
  await expect(page.getByRole('heading', { name: 'Yeni şifrenizi belirleyin' })).toHaveCount(0);
  await expect(page).toHaveURL(/\/employee\/duyurular$/);
  expect(requests).toEqual([{ current_password: 'gecici-parola', new_password: 'yeni-parola-1' }]);
});

test('çalışan şifresini profilinden değiştirir ve sunucu hatasını görür', async ({ page }) => {
  await mockAuthenticatedApi(page);
  let reject = true;
  await page.route('**/api/change-password', route => reject
    ? route.fulfill({ status: 400, json: { error: 'CURRENT_PASSWORD_INVALID', message: 'Mevcut parolanız doğrulanamadı.' } })
    : route.fulfill({ json: adminUser }));

  await page.goto('/employee/kisisel-bilgiler');
  await page.getByRole('button', { name: 'Şifre değiştir' }).click();
  await fillPasswords(page, 'yanlis-parola', 'yeni-parola-1');
  const submit = page.getByRole('button', { name: 'Şifreyi güncelle' });
  await submit.click();
  await expect(page.getByRole('alert')).toHaveText('Mevcut parolanız doğrulanamadı.');

  reject = false;
  await submit.click();
  await expect(page.getByText('Şifreniz değiştirildi.')).toBeVisible();
  await expect(page.getByLabel('Mevcut şifre', { exact: true })).toHaveCount(0);
});
