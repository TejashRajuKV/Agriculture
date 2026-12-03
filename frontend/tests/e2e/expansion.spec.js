import { expect, test } from '@playwright/test';

const login = async (page, username) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByLabel('Email', { exact: true }).fill(`${username}@agriloop.demo`);
  await page.getByLabel('Password', { exact: true }).fill('AgriLoop@2026');
  await page.locator('form').getByRole('button', { name: 'Log in', exact: true }).click();
  return page.getByRole('navigation', { name: 'Main' });
};
const more = async (page, label) => {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('menuitem', { name: label, exact: true }).click();
};

test('mobile harvest draft survives an offline attempt and the demo plan prefills a listing', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'ravi');
  await more(page, 'Harvest planner');
  await page.getByRole('combobox', { name: 'Crop', exact: true }).selectOption({ label: 'Tomato' });
  await page.getByLabel('Expected kg').fill('315');
  await page.route('**/api/harvest', (route) => route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.continue());
  await page.getByRole('button', { name: 'Save harvest plan' }).click();
  await expect(page.getByRole('alert')).toContainText('Cannot reach the AgriLoop server');
  await page.unroute('**/api/harvest');
  await page.reload();
  await more(page, 'Harvest planner');
  await expect(page.getByText('Unsent draft restored.')).toBeVisible();
  await expect(page.getByLabel('Expected kg')).toHaveValue('315');
  const plans = page.getByRole('combobox', { name: 'Your harvest plans' });
  await expect(plans.locator('option').filter({ hasText: 'Tomato' }).first()).toBeAttached();
  await plans.selectOption({ index: 1 });
  await expect(page.getByRole('heading', { name: 'Estimated sale proceeds' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open buyer request' }).first()).toBeVisible();
  await page.getByRole('button', { name: 'Prepare produce listing' }).click();
  const listing = page.getByRole('dialog', { name: 'List your produce' });
  await expect(listing.getByRole('combobox', { name: 'Crop', exact: true }).locator('option:checked')).toHaveText('Tomato');
  await expect(listing.getByLabel('Quantity', { exact: true })).toHaveValue('350');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
});

test('FPO can open the published lot QR trace and export measured collection totals', async ({ page }) => {
  const nav = await login(page, 'fpo.mandya');
  await nav.getByRole('button', { name: 'My FPO', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Supply and buyer demand' })).toBeVisible();
  const demoLotId = await page.evaluate(async () => {
    const response = await fetch('/api/fpo/lots', { headers: { Authorization: `Bearer ${localStorage.getItem('agriloop_token')}` } });
    return (await response.json()).find((item) => item.notes === 'Expansion demo: market-ready tomatoes')?.id;
  });
  expect(demoLotId).toBeTruthy();
  const lot = page.locator('.fl-lot').filter({ hasText: `LOT-${demoLotId}` });
  const create = lot.getByRole('button', { name: 'Create trace link and QR' });
  const revoke = lot.getByRole('button', { name: 'Revoke trace link' });
  await expect(create.or(revoke)).toBeVisible();
  const createdLink = await create.isVisible();
  if (createdLink) await create.click();
  await expect(lot.getByAltText('QR code for the public lot trace')).toBeVisible();
  const trace = await lot.getByRole('link', { name: 'Open public lot trace' }).getAttribute('href');
  const publicPage = await page.context().newPage();
  await publicPage.goto(trace);
  await expect(publicPage.getByText('Produce lot trace')).toBeVisible();
  await expect(publicPage.getByText(/^Published/)).toBeVisible();
  await publicPage.close();
  if (createdLink) {
    await revoke.click();
    await expect(lot.getByRole('button', { name: 'Create trace link and QR' })).toBeVisible();
  }
  await more(page, 'Circularity');
  await expect(page.getByRole('heading', { name: 'Circularity dashboard' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Demo biomass collection hub' })).toBeVisible();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export aggregate CSV' }).click();
  expect((await downloadPromise).suggestedFilename()).toBe('agriloop-circularity.csv');
});

test('buyer can copy a seeded demand request into an editable draft', async ({ page }) => {
  const nav = await login(page, 'buyer.hotel');
  await nav.getByRole('button', { name: 'Marketplace', exact: true }).click();
  await page.getByRole('tab', { name: 'Buyers want' }).click();
  const request = page.locator('.wanted-card').filter({ hasText: 'Expansion demo: firm tomatoes' });
  await request.getByRole('button', { name: 'Copy request' }).click();
  await expect(page.getByLabel('Delivery district and state')).toHaveValue('Mandya, Karnataka');
  await expect(page.getByLabel(/delivery address/i)).toHaveValue('Demo produce collection desk, Mandya, Karnataka');
});
