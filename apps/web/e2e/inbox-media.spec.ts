import { expect, test } from '@playwright/test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { API, createBrokerFixture } from './fixtures';

test('private WhatsApp images render inline, retry safely, and quick replies stay readable with the composer focused', async ({ page, request }, testInfo) => {
  test.setTimeout(90_000);
  const { session } = await createBrokerFixture(request);
  const headers = { Authorization: 'Bearer ' + session.accessToken };
  const image = readFileSync(resolve('public/directory/essel-towers-commons.jpg'));
  const signature = await request.post(API + '/me/uploads/sign', { headers, data: { kind: 'whatsappattachment', contentType: 'image/jpeg' } });
  expect(signature.status()).toBe(201);
  const signed = await signature.json();
  const upload = await request.put(signed.uploadUrl, { headers: { 'Content-Type': 'image/jpeg' }, data: image });
  expect(upload.ok(), await upload.text()).toBe(true);
  const uploaded = await upload.json();
  const mediaUrl = signed.publicUrl ?? uploaded.url;
  expect(mediaUrl).toContain('/api/media/f/whatsappattachment/');
  expect((await request.get(mediaUrl)).status()).toBe(401);

  const { PrismaClient } = createRequire(resolve(__dirname, '../../api/package.json'))('@prisma/client');
  const db = new PrismaClient();
  let conversationId: string;
  try {
    const conversation = await db.conversation.create({ data: {
      organizationId: session.user.organization!.id, channel: 'WHATSAPP', contactKey: '919811100064', contactPhone: '+919811100064', contactName: 'Private media regression',
      lastInboundAt: new Date(),
    } });
    conversationId = conversation.id;
    await db.message.createMany({ data: [
      { conversationId, direction: 'INBOUND', type: 'IMAGE', status: 'RECEIVED', body: '[image]', mediaUrl },
      { conversationId, direction: 'INBOUND', type: 'DOCUMENT', status: 'RECEIVED', body: 'Signed agreement', mediaUrl },
    ] });
  } finally {
    await db.$disconnect();
  }

  let failReads = true;
  await page.route(mediaUrl, async (route) => {
    expect(route.request().headers().authorization).toBe('Bearer ' + session.accessToken);
    if (failReads) {
      await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Temporary attachment failure' }) });
    } else await route.continue();
  });
  await page.goto('/login');
  await page.evaluate((auth) => localStorage.setItem('biq.auth', JSON.stringify(auth)), session);
  await page.goto('/broker/inbox?channel=WHATSAPP&c=' + conversationId);
  const dismiss = page.getByRole('button', { name: 'Not now', exact: true });
  if (await dismiss.isVisible()) await dismiss.click();
  const retry = page.getByRole('button', { name: 'Retry attachment', exact: true });
  await expect(retry).toBeVisible();
  failReads = false;
  await retry.click();
  const preview = page.getByRole('img', { name: 'Image attachment', exact: true });
  await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  await expect(preview).toHaveAttribute('src', /^blob:/);
  await expect(page.getByText('[image]', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open document', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Open image attachment', exact: true }).click();
  const viewer = page.getByRole('dialog', { name: 'WhatsApp attachment', exact: true });
  await expect(viewer.getByRole('img')).toBeVisible();
  await viewer.getByRole('button', { name: 'Close', exact: true }).click();

  for (const [width, height] of [[1440, 900], [390, 844], [390, 500]]) {
    await page.setViewportSize({ width, height });
    const composer = page.getByRole('textbox', { name: /^Write a message/ });
    await composer.focus();
    const reply = page.getByRole('button', { name: 'I am sharing the property photos and pricing details.', exact: true });
    await reply.scrollIntoViewIfNeeded();
    expect(await reply.evaluate((element) => element.scrollHeight <= element.clientHeight && getComputedStyle(element).whiteSpace === 'nowrap')).toBe(true);
    await reply.click();
    await expect(composer).toHaveValue(/I am sharing the property photos and pricing details\./);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    expect(await composer.evaluate((element) => element.getBoundingClientRect().bottom <= innerHeight + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath(`inbox-media-${width}-${height}.png`) });
  }

  await page.setViewportSize({ width: 1440, height: 900 });

  // Simulate a provider/configuration failure without sending any external message.
  const threadResponse = await request.get(API + '/whatsapp/conversations/' + conversationId + '/messages', { headers });
  expect(threadResponse.status()).toBe(200);
  const connectedThread = { ...(await threadResponse.json()), connected: true, windowOpen: true };
  await page.route(API + '/whatsapp/conversations/' + conversationId + '/messages', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(connectedThread) }),
  );
  let sendAttempts = 0;
  await page.route(API + '/whatsapp/send', async (route) => {
    sendAttempts += 1;
    await route.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({
      code: 'MESSAGING_FREE_ONLY', message: 'API send temporarily unavailable',
    }) });
  });
  await page.reload();
  const composer = page.getByRole('textbox', { name: /^Write a message/ });
  await composer.fill('Keep this message after a failed send');
  await page.getByRole('button', { name: 'Send in BrokerIQ', exact: true }).click();
  await expect(page.getByText('API send temporarily unavailable', { exact: true })).toBeVisible();
  await expect(composer).toHaveValue('Keep this message after a failed send');
  await page.getByRole('button', { name: 'Retry in app', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Send in BrokerIQ', exact: true })).toBeEnabled();
  await expect(composer).toHaveValue('Keep this message after a failed send');
  expect(sendAttempts).toBe(1);

});
