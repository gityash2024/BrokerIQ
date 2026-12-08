import { expect, test } from '@playwright/test';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import type { APIRequestContext } from '@playwright/test';
import { API, createBrokerFixture } from './fixtures';

async function uploadAttachment(request: APIRequestContext, headers: Record<string, string>, contentType: string, data: Buffer) {
  const signature = await request.post(API + '/me/uploads/sign', { headers, data: { kind: 'whatsappattachment', contentType } });
  expect(signature.status()).toBe(201);
  const signed = await signature.json();
  const upload = await request.put(signed.uploadUrl, { headers: { 'Content-Type': contentType }, data });
  expect(upload.ok(), await upload.text()).toBe(true);
  return signed.publicUrl ?? (await upload.json()).url;
}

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

  const documentUrl = await uploadAttachment(request, headers, 'application/pdf', readFileSync(resolve('public/guides/BrokerIQ-broker-en.pdf')));

  const { PrismaClient } = createRequire(resolve(__dirname, '../../api/package.json'))('@prisma/client');
  const db = new PrismaClient();
  let conversationId: string;
  try {
    const conversation = await db.conversation.create({
      data: {
        organizationId: session.user.organization!.id,
        channel: 'WHATSAPP',
        contactKey: '919811100064',
        contactPhone: '+919811100064',
        contactName: 'Private media regression',
        lastInboundAt: new Date(),
      },
    });
    conversationId = conversation.id;
    await db.message.createMany({
      data: [
        { conversationId, direction: 'INBOUND', type: 'IMAGE', status: 'RECEIVED', body: '[image]', mediaUrl },
        { conversationId, direction: 'INBOUND', type: 'DOCUMENT', status: 'RECEIVED', body: 'Signed agreement', mediaUrl: documentUrl },
      ],
    });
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

  for (const [width, height] of [
    [1440, 900],
    [390, 844],
    [390, 500],
  ]) {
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
    await route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({
        code: 'MESSAGING_FREE_ONLY',
        message: 'API send temporarily unavailable',
      }),
    });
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

test('inbound scan-bucket voice notes, videos and documents stay in chat with private scope fencing', async ({ page, request }, testInfo) => {
  test.setTimeout(120_000);
  const folder = mkdtempSync(resolve(tmpdir(), 'brokeriq-inbox-media-'));
  try {
    const voice = resolve(folder, 'voice.ogg');
    const audio = resolve(folder, 'voice.m4a');
    const video = resolve(folder, 'clip.mp4');
    const fallback = resolve(folder, 'compatible.mp3');
    const ffmpeg = process.env.PROPERTY_VIDEO_FFMPEG ?? 'ffmpeg';
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:a', 'libopus', voice]);
    execFileSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:a', 'aac', audio]);
    execFileSync(ffmpeg, ['-v', 'error', '-i', voice, '-c:a', 'libmp3lame', fallback]);
    execFileSync(ffmpeg, [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=duration=4:size=240x160:rate=10',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-an',
      video,
    ]);
    const { session } = await createBrokerFixture(request);
    const headers = { Authorization: 'Bearer ' + session.accessToken };
    const requireApi = createRequire(resolve(__dirname, '../../api/package.json'));
    const { zipSync, strToU8 } = requireApi('fflate');
    const docx = Buffer.from(
      zipSync({
        '[Content_Types].xml': strToU8(
          '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        ),
        '_rels/.rels': strToU8(
          '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
        ),
        'word/document.xml': strToU8(
          '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Original property agreement</w:t></w:r></w:p><w:p><w:r><w:t>&lt;script&gt;window.docxExecuted = true&lt;/script&gt;</w:t></w:r></w:p></w:body></w:document>',
        ),
      }),
    );
    const media = [
      { type: 'AUDIO', mime: 'audio/ogg', body: '[audio]', bytes: readFileSync(voice) },
      { type: 'AUDIO', mime: 'audio/mp4', body: '[audio]', bytes: readFileSync(audio) },
      { type: 'VIDEO', mime: 'video/mp4', body: 'Walkthrough caption', bytes: readFileSync(video) },
      { type: 'DOCUMENT', mime: 'application/pdf', body: 'Broker guide', bytes: readFileSync(resolve('public/guides/BrokerIQ-broker-en.pdf')) },
      {
        type: 'DOCUMENT',
        mime: 'text/plain',
        body: 'Property note',
        bytes: Buffer.from('Original property note\n<script>window.attachmentExecuted = true</script>'),
      },
      { type: 'DOCUMENT', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', body: 'Original document', bytes: docx },
      { type: 'IMAGE', mime: 'image/jpeg', body: '[image]', bytes: readFileSync(resolve('public/directory/essel-towers-commons.jpg')) },
    ];
    // Match the real inbound WhatsApp persister: putSource writes scan/<organization>/... .
    // The Playwright API uses this same dedicated media root and development encryption key.
    const isolatedDatabase = new URL(process.env.DATABASE_URL!);
    expect(isolatedDatabase.pathname).toMatch(/^\/brokeriq_test_browser_/);
    process.env.MEDIA_ROOT = resolve(tmpdir(), 'brokeriq-browser-tests', isolatedDatabase.pathname.slice(1));
    const { LocalStorageService } = requireApi('./dist/src/core/media/local-storage.service');
    const storage = new LocalStorageService();
    const otherFirm = await createBrokerFixture(request);
    const otherHeaders = { Authorization: 'Bearer ' + otherFirm.session.accessToken };
    const uploaded = [];
    for (const item of media) {
      const key = await storage.putSource(item.bytes, item.mime, session.user.organization!.id);
      const mediaUrl = API + '/media/f/' + key;
      expect(mediaUrl).toContain('/media/f/scan/' + session.user.organization!.id + '/');
      expect((await request.get(mediaUrl)).status()).toBe(401);
      expect((await request.get(mediaUrl, { headers: otherHeaders })).status()).toBe(403);
      uploaded.push({ ...item, mediaUrl });
    }
    for (const render of ['info', 'playback']) {
      expect((await request.get(uploaded[0].mediaUrl + '?render=' + render, { headers: otherHeaders })).status()).toBe(403);
    }
    expect((await request.get(uploaded[3].mediaUrl + '?render=page&page=1', { headers: otherHeaders })).status()).toBe(403);
    expect((await request.get(uploaded[5].mediaUrl + '?render=text', { headers: otherHeaders })).status()).toBe(403);
    const { PrismaClient } = createRequire(resolve(__dirname, '../../api/package.json'))('@prisma/client');
    const db = new PrismaClient();
    let conversationId: string;
    try {
      const conversation = await db.conversation.create({
        data: {
          organizationId: session.user.organization!.id,
          channel: 'WHATSAPP',
          contactKey: '919811100065',
          contactPhone: '+919811100065',
          contactName: 'Private playable attachments',
          lastInboundAt: new Date(),
        },
      });
      conversationId = conversation.id;
      await db.message.createMany({
        data: uploaded.map(({ type, body, mediaUrl }) => ({
          conversationId,
          direction: 'INBOUND' as const,
          type: type as any,
          status: 'RECEIVED' as const,
          body,
          mediaUrl,
        })),
      });
    } finally {
      await db.$disconnect();
    }

    // Simulate legacy generic MIME for one voice note; decode from the signature, not the URL.
    await page.route(uploaded[0].mediaUrl, async (route) => {
      expect(route.request().headers().authorization).toBe(headers.Authorization);
      const response = await route.fetch();
      await route.fulfill({ response, contentType: 'application/octet-stream' });
    });
    let fallbackReads = 0;
    await page.route(uploaded[0].mediaUrl + '?render=playback', async (route) => {
      expect(route.request().headers().authorization).toBe(headers.Authorization);
      fallbackReads += 1;
      await route.fulfill({ status: 200, contentType: 'audio/mpeg', body: readFileSync(fallback) });
    });
    await page.goto('/login');
    await page.evaluate((auth) => localStorage.setItem('biq.auth', JSON.stringify(auth)), session);
    await page.addInitScript(() => {
      const original = URL.revokeObjectURL.bind(URL);
      (window as any).revokedAttachments = [];
      URL.revokeObjectURL = (url: string) => {
        (window as any).revokedAttachments.push(url);
        original(url);
      };
    });
    await page.goto('/broker/inbox?channel=WHATSAPP&c=' + conversationId);
    const dismiss = page.getByRole('button', { name: 'Not now', exact: true });
    if (await dismiss.isVisible()) await dismiss.click();
    const originalUrl = page.url();
    const inboundImage = page.getByRole('img', { name: 'Image attachment', exact: true });
    await expect.poll(() => inboundImage.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
    await page.getByRole('button', { name: 'Open image attachment', exact: true }).click();
    const imageViewer = page.getByRole('dialog', { name: 'WhatsApp attachment', exact: true });
    await expect(imageViewer.getByRole('img')).toBeVisible();
    await imageViewer.getByRole('button', { name: 'Close', exact: true }).click();
    const audios = page.locator('audio[aria-label="Audio attachment"]');
    const clip = page.locator('video[aria-label="Video attachment"]');
    await expect(audios).toHaveCount(2);
    await expect(clip).toBeVisible();
    for (const audioElement of await audios.all()) {
      await expect(audioElement).toHaveAttribute('src', /^blob:/);
      await expect.poll(() => audioElement.evaluate((element: HTMLAudioElement) => element.readyState)).toBeGreaterThanOrEqual(1);
      await audioElement.evaluate((element: HTMLAudioElement) => {
        element.currentTime = 0.5;
        return element.play();
      });
      await expect.poll(() => audioElement.evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0.5);
    }
    // Starting a different attachment stops the first voice note, matching chat playback.
    expect(await audios.first().evaluate((element: HTMLAudioElement) => element.paused)).toBe(true);
    await expect(clip).toHaveAttribute('playsinline', '');
    await expect.poll(() => clip.evaluate((element: HTMLVideoElement) => element.videoWidth)).toBe(240);
    await clip.evaluate((element: HTMLVideoElement) => {
      element.currentTime = 0.5;
      return element.play();
    });
    await expect.poll(() => clip.evaluate((element: HTMLVideoElement) => element.currentTime)).toBeGreaterThan(0.5);
    expect(await audios.nth(1).evaluate((element: HTMLAudioElement) => element.paused)).toBe(true);
    await clip.evaluate((element: HTMLVideoElement) => element.pause());
    await clip.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('audio-video-desktop.png') });
    await page.setViewportSize({ width: 390, height: 844 });
    await clip.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath('audio-video-mobile-web.png') });
    await page.setViewportSize({ width: 1280, height: 720 });
    const oldVoiceUrl = await audios.first().getAttribute('src');
    await audios.first().evaluate((element) => element.dispatchEvent(new Event('error')));
    await expect.poll(() => fallbackReads).toBe(1);
    await expect.poll(() => audios.first().getAttribute('src')).not.toBe(oldVoiceUrl);
    await expect.poll(() => audios.first().evaluate((element: HTMLAudioElement) => element.readyState)).toBeGreaterThanOrEqual(1);
    await audios.first().evaluate((element: HTMLAudioElement) => element.play());
    await expect.poll(() => audios.first().evaluate((element: HTMLAudioElement) => element.currentTime)).toBeGreaterThan(0);
    await audios.first().evaluate((element: HTMLAudioElement) => element.pause());
    // If the converted player also fails, saving must fetch the unchanged original OGG.
    await audios.first().evaluate((element) => element.dispatchEvent(new Event('error')));
    await expect(page.getByRole('button', { name: 'Download original', exact: true })).toBeVisible();
    const originalDownload = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download original', exact: true }).click();
    const originalFile = await originalDownload;
    expect(readFileSync((await originalFile.path())!)).toEqual(uploaded[0].bytes);
    expect(fallbackReads).toBe(1);
    await expect(page.getByText('Walkthrough caption', { exact: true })).toBeVisible();
    await expect(page.getByText('[audio]', { exact: true })).toHaveCount(0);

    const documentButtons = page.getByRole('button', { name: 'Open document', exact: true });
    await documentButtons.first().click();
    const pdfPage = page.getByRole('img', { name: 'PDF attachment page 1', exact: true });
    await expect(pdfPage).toBeVisible();
    await expect.poll(() => pdfPage.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
    await page.getByRole('button', { name: 'Next PDF page', exact: true }).click();
    await expect(page.getByRole('img', { name: 'PDF attachment page 2', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Enlarge PDF attachment', exact: true }).click();
    const documentViewer = page.getByRole('dialog', { name: 'Document attachment', exact: true });
    await expect(documentViewer.getByRole('img', { name: 'PDF attachment full-size page 2', exact: true })).toBeVisible();
    await documentViewer.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('img', { name: 'PDF attachment page 2', exact: true }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('pdf-in-chat.png') });
    await page.getByRole('button', { name: 'Open document', exact: true }).first().click();
    await expect(page.locator('pre')).toHaveText('Original property note\n<script>window.attachmentExecuted = true</script>');
    expect(await page.evaluate(() => (window as any).attachmentExecuted)).toBeUndefined();
    await page.getByRole('button', { name: 'Open document', exact: true }).click();
    const documentText = page.getByLabel('Document text preview', { exact: true });
    await expect(documentText).toContainText('Original property agreement');
    await expect(documentText).toContainText('<script>window.docxExecuted = true</script>');
    expect(await page.evaluate(() => (window as any).docxExecuted)).toBeUndefined();
    await documentText.scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath('docx-in-chat.png') });
    const download = page.getByRole('link', { name: 'Download document', exact: true });
    await expect(download).toHaveCount(3);
    for (const link of await download.all()) await expect(link).toHaveAttribute('href', /^blob:/);
    const file = page.waitForEvent('download');
    await download.nth(2).click();
    const downloadedDocument = await file;
    expect(downloadedDocument.suggestedFilename()).toMatch(/^whatsapp-attachment(?:\.docx)?$/);
    expect(readFileSync((await downloadedDocument.path())!)).toEqual(docx);
    expect(page.url()).toBe(originalUrl);
    expect(page.context().pages()).toHaveLength(1);
    await page.screenshot({ path: testInfo.outputPath('in-chat-playable-media.png') });

    const oldUrls = await page
      .locator('audio,video,iframe[title="PDF attachment"]')
      .evaluateAll((elements) => elements.map((element) => element.getAttribute('src')));
    await page.evaluate(() => {
      localStorage.removeItem('biq.auth');
      window.dispatchEvent(new Event('biq-auth'));
    });
    await expect.poll(() => page.evaluate((urls) => urls.every((url) => (window as any).revokedAttachments.includes(url)), oldUrls)).toBe(true);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
