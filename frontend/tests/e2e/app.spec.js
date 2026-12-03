import { expect, test } from '@playwright/test';

const login = async (page) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill('ravi@agriloop.demo');
  await page.getByLabel('Password', { exact: true }).fill('AgriLoop@2026');
  await page.locator('form').getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Welcome back, Ravi/ })).toBeVisible();
};

test('desktop farmer can sign in and open procurement, marketplace and market prices', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page);
  const nav = page.getByRole('navigation', { name: 'Main' });
  await nav.getByRole('button', { name: 'Procurement', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Mandya/ }).first()).toBeVisible();
  await nav.getByRole('button', { name: 'Marketplace', exact: true }).click();
  await expect(page.getByRole('heading', { name: /Marketplace/ }).first()).toBeVisible();
  await page.route('**/api/market/crops', (route) => route.fulfill({
    status: 502, json: { error: 'Cannot reach the AgriLoop server.' }
  }));
  await nav.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Market prices' }).click();
  await expect(page.getByRole('heading', { name: 'Crop Market Dashboard' })).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('Cannot reach the AgriLoop server.');
  await page.unroute('**/api/market/crops');
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.getByRole('table').getByRole('row').nth(1)).toBeVisible();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(page.getByRole('button', { name: 'Log in', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('mobile session survives an unavailable API and can be restored', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page);
  await page.route('**/api/auth/me', (route) => route.fulfill({
    status: 503, json: { error: 'The AgriLoop database is temporarily unavailable.' }
  }));
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('database is temporarily unavailable');
  await page.unroute('**/api/auth/me');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: /Welcome back, Ravi/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
});

for (const [kind, endpoint, missing] of [
  ['listing', 'listings', 'This listing is no longer available'],
  ['receipt', 'receipts', 'This receipt is not available']
]) {
  test(`shared ${kind} distinguishes connection failure from a missing record`, async ({ page }) => {
    const routePattern = `**/api/public/${endpoint}/*`;
    await page.route(routePattern, (route) => route.fulfill({
      status: 502, json: { error: 'Cannot reach the AgriLoop server.' }
    }));
    await page.goto(`/?${kind}=missing`);
    await expect(page.getByRole('alert')).toContainText('Cannot reach the AgriLoop server.');
    await page.unroute(routePattern);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page.getByRole('heading', { name: missing })).toBeVisible();
  });
}

test('the web origin proxies both the API and the upload route', async ({ request }) => {
  const health = await request.get('/api/health');
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({ status: 'healthy', mongodb: 'connected' });
  const upload = await request.get('/uploads/missing-connection-test.png');
  expect(upload.status()).toBe(404);
  expect(await upload.json()).toEqual({ error: 'Photo not found' });
});

test('a seeded produce listing opens through its public share link', async ({ page, request }) => {
  const session = await request.post('/api/auth/login', {
    data: { email: 'ravi@agriloop.demo', password: 'AgriLoop@2026' }
  });
  expect(session.ok()).toBeTruthy();
  const { token } = await session.json();
  const response = await request.get('/api/marketplace/listings?kind=PRODUCE', {
    headers: { Authorization: `Bearer ${token}` }
  });
  expect(response.ok()).toBeTruthy();
  const [listing] = await response.json();
  expect(listing).toBeDefined();
  await page.goto(`/?listing=${listing.id}`);
  await expect(page.getByRole('heading', { name: listing.title })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Log in or sign up as a buyer to order' })).toBeVisible();
});
