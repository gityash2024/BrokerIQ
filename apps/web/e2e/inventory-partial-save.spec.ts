import { expect, test, type Page } from '@playwright/test';
import type { AuthResponse } from '@brokeriq/shared';
import { API, createBrokerFixture } from './fixtures';

async function authenticated(page: Page, session: AuthResponse) {
  await page.addInitScript((value) => {
    localStorage.setItem('biq.auth', JSON.stringify(value));
    document.cookie = `biq_role=${value.user.role};path=/`;
    localStorage.setItem('biq.lang', 'en');
    localStorage.setItem('biq.lang.prompted', '1');
    for (const key of ['inventory', 'workspace', 'broker']) localStorage.setItem(`biq.tour.v1:${value.user.id}:${value.user.role}:${key}`, 'done');
  }, session);
}

for (const width of [390, 1440])
  test(`partial Inventory and Survey at ${width}px preserve the entered values and only write after Continue`, async ({ page, request }) => {
    await page.setViewportSize({ width, height: 900 });
    const { session } = await createBrokerFixture(request);
    await authenticated(page, session);
    const headers = { Authorization: 'Bearer ' + session.accessToken };
    let writes = 0;
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url() === API + '/inventory') writes++;
    });
    await page.goto('/broker/inventory/new');
    await page.getByLabel('Owner 1 name', { exact: true }).fill('Partial owner name');
    await page.getByRole('button', { name: 'Save property', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Save with missing details?', exact: true });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Sector / locality');
    await expect(dialog).toContainText('Availability is not confirmed');
    expect(writes).toBe(0);
    await dialog.getByRole('button', { name: 'Edit details', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByLabel('Owner 1 name', { exact: true })).toHaveValue('Partial owner name');
    expect(writes).toBe(0);
    await page.getByRole('button', { name: 'Save property', exact: true }).click();
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.screenshot({ path: test.info().outputPath(`partial-confirm-${width}.png`) });
    const saved = page.waitForResponse((response) => response.url() === API + '/inventory' && response.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'Continue saving', exact: true }).click();
    const response = await saved;
    expect(response.status(), await response.text()).toBe(201);
    const item = await response.json();
    expect(item).toMatchObject({
      status: 'DRAFT',
      availability: 'UNKNOWN',
      verificationStatus: 'NEEDS_REVIEW',
      sector: null,
      houseNo: null,
      monthlyRent: null,
    });
    expect(item.contacts).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Partial owner name', phone: null })]));
    expect(writes).toBe(1);
    const persisted = await request.get(API + '/inventory/' + item.id, { headers });
    expect(persisted.status()).toBe(200);
    expect((await persisted.json()).contacts[0].name).toBe('Partial owner name');

    await page.goto('/broker/inventory/new?survey=1');
    await page.getByLabel('Owner 1 name', { exact: true }).fill('Partial survey owner');
    await page.getByRole('button', { name: 'Save to Survey', exact: true }).click();
    await expect(dialog).toBeVisible();
    const surveySaved = page.waitForResponse((res) => res.url() === API + '/inventory' && res.request().method() === 'POST');
    await dialog.getByRole('button', { name: 'Continue saving', exact: true }).click();
    const survey = await surveySaved;
    expect(survey.status(), await survey.text()).toBe(201);
    expect(await survey.json()).toMatchObject({ sourceType: 'SURVEY', status: 'DRAFT', availability: 'UNKNOWN', sector: null });
  });
