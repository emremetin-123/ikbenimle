import { expect, test } from '@playwright/test';
import { adminUser, mockAuthenticatedApi } from './fixtures';

test('yönetici izin ve bordroyu kapatınca menü, ana sayfa ve belgeler güncellenir', async ({ page }) => {
  let disabled: string[] = [];
  const blockedCalls: string[] = [];
  await mockAuthenticatedApi(page);
  await page.route('**/api/session', route => route.fulfill({ json: { ...adminUser, disabled_modules: disabled } }));
  await page.route('**/api/admin/module-settings', route => {
    disabled = route.request().postDataJSON().disabled_modules;
    return route.fulfill({ json: { disabled_modules: disabled } });
  });

  await page.route('**/document-request-types', route => route.fulfill({ json: [] }));

  await page.goto('/employee/moduller/moduller');
  await page.getByRole('checkbox', { name: /İzin Talebi/ }).uncheck();
  await page.getByRole('checkbox', { name: /Bordro/ }).uncheck();
  await page.getByRole('button', { name: 'Kaydet' }).click();
  await expect(page.getByRole('status')).toHaveText('Modül ayarları kaydedildi.');
  expect(disabled).toEqual(['leave', 'payroll']);
  await expect(page.locator('.employee-sidebar-nav a[href="/employee/izinler"]')).toHaveCount(0);

  page.on('request', request => {
    if (/\/api\/(leave-requests|documents)/.test(request.url())) blockedCalls.push(request.url());
  });
  await page.goto('/employee/izinler');
  await expect(page).toHaveURL(/\/employee\/anasayfa$/);
  await expect(page.getByText('Bekleyen eğitimler')).toBeVisible();
  await expect(page.getByText('Kalan izin bakiyesi')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'İzin Talebi' })).toHaveCount(0);
  const summary = await page.locator('.home-summary').boundingBox();
  const lastCard = await page.locator('.home-summary-card').last().boundingBox();
  const firstCard = await page.locator('.home-summary-card').first().boundingBox();
  const stacked = firstCard!.y !== lastCard!.y;
  expect(firstCard!.width).toBeGreaterThan(summary!.width * (stacked ? 0.95 : 0.45));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.goto('/employee/belgelerim');
  await expect(page.getByRole('button', { name: 'Taleplerim' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bordrolarım' })).toHaveCount(0);
  await page.goto('/employee/moduller/belgeler');
  await expect(page.getByRole('button', { name: 'Belge Türleri' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bordro Yükleme' })).toHaveCount(0);
  expect(blockedCalls).toEqual([]);
});
