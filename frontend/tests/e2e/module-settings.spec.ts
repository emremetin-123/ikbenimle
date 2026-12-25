import AxeBuilder from '@axe-core/playwright';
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
  await page.getByRole('switch', { name: 'İzin Talebi' }).click();
  await expect(page.getByText('İzin Talebi kapatıldı.')).toBeVisible();
  await page.getByRole('switch', { name: 'Bordro' }).click();
  await expect(page.getByText('Bordro kapatıldı.')).toBeVisible();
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

test('tüm modüller kapalıyken ana sayfa ve profil çalışır, kapalı adresler çağrılmaz', async ({ page }) => {
  await mockAuthenticatedApi(page);
  await page.goto('/employee/moduller/moduller');
  const boxes = page.locator('.module-settings-page').getByRole('switch');
  await expect(boxes).toHaveCount(17);
  let disabled: string[] = [];
  await page.route('**/api/session', route => route.fulfill({ json: { ...adminUser, disabled_modules: disabled } }));
  await page.route('**/api/admin/module-settings', route => {
    disabled = route.request().postDataJSON().disabled_modules;
    return route.fulfill({ json: { disabled_modules: disabled } });
  });
  for (const [index, box] of (await boxes.all()).entries()) {
    await box.click();
    await expect.poll(() => disabled.length).toBe(index + 1);
    await expect(page.locator('.module-settings-groups')).toHaveAttribute('aria-busy', 'false');
  }
  expect(disabled).toHaveLength(17);

  const calls: string[] = [];
  const errors: string[] = [];
  page.on('request', request => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith('/api/')) calls.push(pathname);
  });
  page.on('pageerror', error => errors.push(error.message));

  for (const path of [
    'izinler', 'belgelerim', 'egitimler', 'egitimler/42', 'duyurular', 'oneri-sikayet', 'rehber', 'kariyer', 'kariyer/12',
    'bilgi-portali', 'anketler', 'servis-guzergahlari', 'polivalans', 'moduller/egitimler', 'moduller/belgeler',
    'moduller/haberler', 'moduller/yemek-menusu', 'moduller/duygu-analizi', 'moduller/polivalans',
  ]) {
    await page.goto(`/employee/${path}`);
    await expect(page).toHaveURL(/\/employee\/anasayfa$/);
  }
  await expect(page.locator('.home-quick-link')).toHaveCount(1);
  await expect(page.locator('.home-summary, .home-feed-grid, .home-details-grid')).toHaveCount(0);
  await expect(page.locator('.bottom-nav a')).toHaveCount(2);
  await page.goto('/employee/kisisel-bilgiler');
  await expect(page.locator('.profile-hero-title')).toBeVisible();
  await expect(page.locator('.profile-summary')).toHaveCount(0);
  await page.goto('/employee/moduller/kullanicilar');
  await expect(page).toHaveURL(/kullanicilar$/);

  expect(errors).toEqual([]);
  expect(calls.filter(path => !/^\/api\/(session|user\/profile|chatbot\/settings|notifications|push|admin\/users)/.test(path))).toEqual([]);
});

test('kalan ana sayfa kartları satırı doldurur', async ({ page }) => {
  await mockAuthenticatedApi(page);
  await page.route('**/api/session', route => route.fulfill({
    json: { ...adminUser, disabled_modules: ['news', 'meals', 'leave', 'reminders'] },
  }));
  await page.goto('/employee/anasayfa');
  for (const [grid, item] of [['.home-summary', '.home-summary-card'], ['.home-feed-grid', '.home-announcements'], ['.home-details-grid', '.home-birthdays']]) {
    const outer = await page.locator(grid).boundingBox();
    const inner = await page.locator(item).boundingBox();
    expect(inner!.width, item).toBeGreaterThan(outer!.width * 0.98);
  }
});

test('modül ekranı erişilebilir, taşmaz ve kayıt hatasında eski duruma döner', async ({ page }) => {
  await mockAuthenticatedApi(page);
  await page.route('**/api/admin/module-settings', route => route.fulfill({ status: 500, json: { error: 'X', message: 'Kaydedilemedi' } }));
  await page.goto('/employee/moduller/moduller');
  const survey = page.getByRole('switch', { name: 'Anketler' });
  await survey.click();
  await expect(page.getByText('Kaydedilemedi')).toBeVisible();
  await expect(survey).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  for (const row of await page.locator('.module-settings-row').all()) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const lastSwitch = (await page.getByRole('switch').last().boundingBox())!;
  const assistant = (await page.getByRole('button', { name: 'Portal asistanını aç' }).boundingBox())!;
  const overlaps = lastSwitch.x < assistant.x + assistant.width && lastSwitch.x + lastSwitch.width > assistant.x
    && lastSwitch.y < assistant.y + assistant.height && lastSwitch.y + lastSwitch.height > assistant.y;
  expect(overlaps).toBe(false);
  const result = await new AxeBuilder({ page }).include('.module-settings-page').withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(result.violations).toEqual([]);
});
