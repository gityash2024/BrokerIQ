import { expect, test } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { API, createBrokerFixture } from './fixtures';

async function signIn(page: any, session: any) {
  await page.addInitScript((value: any) => {
    localStorage.setItem('biq.auth', JSON.stringify(value));
    localStorage.setItem('biq.lang', 'en');
    localStorage.setItem('biq.lang.prompted', '1');
    document.cookie = `biq_role=${value.user.role};path=/`;
  }, session);
}

test('Legacy scanner keeps private recovery and safely retries a lost import response', async ({ page, request }) => {
  const { session } = await createBrokerFixture(request);
  await signIn(page, session);
  await page.setViewportSize({ width: 390, height: 920 });
  await page.goto('/broker/scanner/listing-drafts');
  await expect(page.getByRole('button', { name: 'Manual row' })).toBeEnabled();
  const tour = page.getByRole('button', { name: 'Not now', exact: true });
  if (await tour.isVisible()) await tour.click();
  await page.getByRole('button', { name: 'Manual row' }).click();
  await page.getByRole('button', { name: 'Edit row 1' }).click();
  const editor = page.getByRole('dialog');
  await editor.getByLabel('Locality', { exact: true }).selectOption({ label: 'Sector 57' });
  await editor.getByLabel('Rent / month').fill('42000');
  await editor.getByLabel('Unit', { exact: true }).fill('Isolated QA-701');
  await editor.getByLabel('Notes').fill('Recorded draft facts');
  await editor.getByRole('button', { name: 'Done', exact: true }).click();
  await page.waitForTimeout(400);
  await page.reload();
  await page.getByRole('button', { name: 'Restore draft' }).click();
  await expect(page.getByText('Isolated QA-701', { exact: false })).toBeVisible();
  const ids: string[][] = [];
  let lost = false;
  await page.route('**/api/ai/scan/import', async (route) => {
    const response = await route.fetch();
    expect(response.status()).toBe(201);
    ids.push((await response.json()).ids);
    if (!lost) {
      lost = true;
      await route.abort('failed');
    } else await route.fulfill({ response });
  });
  await page.getByRole('button', { name: 'Drafts', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Drafts', exact: true })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Edit row 1' })).toBeVisible();
  await page.getByRole('button', { name: 'Drafts', exact: true }).click();
  await expect(page.getByText(/draft.*बन|draft listings|Draft listings/i).first()).toBeVisible();
  expect(ids).toHaveLength(2);
  expect(ids[1]).toEqual(ids[0]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('Legacy AI description requires editable review and never overwrites newer text', async ({ page, request }) => {
  const { session } = await createBrokerFixture(request);
  const headers = { Authorization: 'Bearer ' + session.accessToken };
  const locs = await (await request.get(API + '/public/localities')).json();
  const loc = locs.find((x: any) => x.name === 'Sector 57');
  const imported = await request.post(API + '/ai/scan/import', {
    headers,
    data: {
      rows: [
        {
          clientRowId: randomUUID(),
          purpose: 'RENT',
          propertyType: 'APARTMENT',
          localityId: loc.id,
          price: 42000,
          area: 1200,
          bedrooms: 2,
          notes: 'Original draft facts',
        },
      ],
      submit: false,
    },
  });
  expect(imported.status()).toBe(201);
  const id = (await imported.json()).ids[0];
  await signIn(page, session);
  await page.goto(`/broker/listings/${id}/edit`);
  const tour = page.getByRole('button', { name: 'Not now', exact: true });
  if (await tour.isVisible()) await tour.click();
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: /^(Next|आगे)$/ }).click();
  const description = page.locator('textarea').first();
  await expect(description).toHaveValue('Original draft facts');
  let release: (() => void) | undefined;
  await page.route('**/api/listings/ai/description', async (route) => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ description: 'A factual AI suggestion.' }) });
  });
  await page.getByRole('button', { name: 'Draft with AI' }).click();
  await expect.poll(() => !!release).toBe(true);
  await description.fill('Newer authored description');
  release!();
  await expect(page.getByRole('alert').filter({ hasText: /Property details changed/ })).toBeVisible();
  await expect(description).toHaveValue('Newer authored description');
  await page.unroute('**/api/listings/ai/description');
  await page.route('**/api/listings/ai/description', (route) =>
    route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ description: 'A factual AI suggestion.' }) }),
  );
  await page.getByRole('button', { name: 'Draft with AI' }).click();
  const preview = page.getByRole('dialog', { name: 'Review AI description' });
  await expect(preview).toBeVisible();
  await expect(description).toHaveValue('Newer authored description');
  await preview.getByLabel('AI description suggestion').fill('Reviewed and edited facts.');
  await preview.getByRole('button', { name: 'Use description' }).click();
  await expect(description).toHaveValue('Reviewed and edited facts.');
  const stored = await (await request.get(API + '/listings/' + id + '?track=0', { headers })).json();
  expect(stored.description).toBe('Original draft facts');
  expect(stored.status).toBe('DRAFT');
});
