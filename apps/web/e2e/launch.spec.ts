import { expect, test } from '@playwright/test';
import { API, createBrokerFixture } from './fixtures';
import { moduleAllowed } from '@brokeriq/shared';
let brokerEmail = '';
test.beforeAll(async ({ request }) => {
  brokerEmail = (await createBrokerFixture(request)).email;
});
async function login(page: any, email = brokerEmail, password = 'FixtureBroker123') {
  await page.goto('/login');
  const tab = page.getByRole('button', { name: /Password/ }).first();
  if (await tab.isVisible()) await tab.click();
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(password);
  await page.locator('input[type=password]').press('Enter');
  await expect(page).toHaveURL(email.startsWith('admin') ? /\/admin/ : /\/broker/);
}
test('branded landing and consumer entry points', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Your brokerage,.*organised/ })).toBeVisible();
  await page.getByRole('link', { name: 'Open workspace', exact: true }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await page.goto('/buy');
  await expect(page).toHaveURL(/\/buy$/);
});
test('broker imports a requirement, reviews it and uses ledger filters', async ({ page, request }) => {
  await login(page);
  await page.goto('/broker/imports');
  await expect(page.getByRole('heading', { name: /Capture|Inbox|Import/ }).first()).toBeVisible();
  const auth = await page.evaluate(() => JSON.parse(localStorage.getItem('biq.auth')!));
  const response = await request.post(`${API}/imports`, {
    headers: { Authorization: `Bearer ${auth.accessToken}` },
    data: { sourceType: 'TEXT', rawText: `Requirement 2 BHK, rent, Sector 45, budget 45k to 55k. Isolated UI validation ${Date.now()}.` },
  });
  expect(response.status()).toBe(201);
  const captured = await response.json();
  await page.goto(`/broker/imports/${captured.id}`);
  await page.getByRole('button', { name: 'Review source & fields' }).first().click({ timeout: 20000 });
  await page.getByRole('button', { name: 'Save requirement' }).click();
  await page.getByRole('button', { name: 'Approve saved records' }).click();
  await expect(page.getByText('No entries match this view.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'All entries', exact: true }).click();
  await expect(page.getByText(/^Source \d+ · APPROVED$/)).toBeVisible();
  const property = await request.post(API + '/inventory', {
    headers: { Authorization: `Bearer ${auth.accessToken}` },
    data: { houseNo: '54', sector: 'Sector 45', purpose: 'RENT', monthlyRent: 20000 },
  });
  expect(property.status(), await property.text()).toBe(201);
  await page.goto('/broker/inventory/data');
  await page
    .getByRole('button', { name: /Filters/ })
    .first()
    .click();
  await expect(page.getByRole('combobox').filter({ has: page.locator('option[value=UNKNOWN]') })).toBeVisible();
  await page.getByRole('button', { name: /Show results/ }).click();
  await expect(page.locator('table')).toBeVisible();
  await page.getByRole('link', { name: 'Add property', exact: true }).click();
  await page.getByText('Additional property details', { exact: true }).click();
  await page.getByLabel('Additional rooms (use unspecified)', { exact: true }).fill('1');
  await expect(page.getByLabel('Additional rooms (use unspecified)', { exact: true })).toHaveValue('1');
  // Close without saving a synthetic property; persistence/filtering is covered
  // against the isolated database in source-ledger.e2e-spec.ts.
  page.once('dialog', (dialog) => dialog.accept());
  await page.keyboard.press('Escape');
  const config = await (await request.get(API + '/public/config')).json();
  await page.goto('/broker/deals');
  const dealsAvailable = moduleAllowed(config.modules, 'deals', 'BROKER_ADMIN');
  await expect(page.getByRole('heading', { name: dealsAvailable ? 'Deals & commission' : 'Deals & invoices', exact: true })).toBeVisible({ timeout: 20_000 });
});
test('admin module toggle blocks direct route and restores navigation', async ({ page, request }) => {
  await login(page, 'admin.web@e2e.test', process.env.SUPER_ADMIN_PASSWORD || 'Admin@12345');
  await expect(page.getByRole('heading', { name: 'Platform overview', exact: true })).toBeVisible();
  const auth = await page.evaluate(() => JSON.parse(localStorage.getItem('biq.auth')!));
  const headers = { Authorization: `Bearer ${auth.accessToken}` };
  const config = await (await request.get(`${API}/public/config`)).json();
  try {
    expect(
      (await request.patch(`${API}/admin/modules/inventory`, { headers, data: { state: 'COMING_SOON', roles: ['BROKER_ADMIN', 'SUPER_ADMIN'] } })).ok(),
    ).toBeTruthy();
    const broker = await request.post(`${API}/auth/login`, { data: { email: brokerEmail, password: 'FixtureBroker123' } });
    expect((await request.get(`${API}/inventory`, { headers: { Authorization: `Bearer ${(await broker.json()).accessToken}` } })).status()).toBe(403);
  } finally {
    const restored = await request.patch(`${API}/admin/modules/inventory`, { headers, data: config.modules.inventory });
    expect(restored.ok()).toBe(true);
  }
  await page.goto('/admin/settings');
  await expect(page).toHaveURL(/\/admin\/settings\/integrations/);
  await expect(page.getByRole('heading', { name: 'Credentials center' })).toBeVisible();
  await page.goto('/admin/modules');
  await expect(page.getByRole('heading', { name: 'Modules & permissions', exact: true })).toBeVisible();
});

test('the former Area Directory route opens Inventory and source-backed records keep unknown coordinates', async ({ page, request }) => {
  await login(page);
  await page.goto('/broker/inventory/directory');
  await expect(page).toHaveURL(/\/broker\/inventory$/);
  await expect(page.getByRole('heading', { name: 'Available Inventory', exact: true })).toBeVisible();
  const session = await page.evaluate(() => JSON.parse(localStorage.getItem('biq.auth')!));
  const headers = { Authorization: 'Bearer ' + session.accessToken };
  const response = await request.get(API + '/area-directory', { headers, params: { search: '102 EDEN ESTATE', provider: 'HARERA' } });
  expect(response.ok(), await response.text()).toBe(true);
  const project = (await response.json()).items.find(({ name }: { name: string }) => name === '102 EDEN ESTATE');
  expect(project).toMatchObject({ provider: 'HARERA', latitude: null, longitude: null });
  expect(project.sourceUrl).toContain('haryanarera.gov.in');
  const mapped = await request.get(API + '/area-directory/map', { headers, params: { search: '102 EDEN ESTATE' } });
  expect(mapped.ok(), await mapped.text()).toBe(true);
  expect((await mapped.json()).items).not.toContainEqual(expect.objectContaining({ id: project.id }));
});
