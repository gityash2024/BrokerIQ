#!/usr/bin/env node
// Deterministic sizes and containers from the approved ImageGen master. No new drawing.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const sharp = require(path.join(root, 'node_modules/.pnpm/sharp@0.34.5/node_modules/sharp'));
const input = path.join(root, 'docs/brand/brokeriq-app-icon-master.png');
const approved = path.join(root, 'docs/brand/brokeriq-approved-reference.png');
const transparent = path.join(root, 'docs/brand/brokeriq-mark-transparent.png');
const out = path.join(root, 'apps/web/public/brand');
const mobile = path.join(root, 'apps/mobile/assets');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
(async () => {
  fs.mkdirSync(out, { recursive: true });
  // Approved-emblem transparent edit: retain alpha for inline logos and favicon.
  // Native launchers retain the explicit platform tile behind that same emblem.
  const originalMark = await sharp(transparent).png().toBuffer();
  const master = await sharp({ create: { width: 1024, height: 1024, channels: 3, background: '#10043D' } })
    .composite([{ input: await sharp(originalMark).resize(660, 660).toBuffer(), left: 182, top: 182 }])
    .png()
    .toBuffer();
  const mark = await sharp(originalMark).resize(256, 256).png().toBuffer();
  fs.writeFileSync(path.join(out, 'mark.png'), mark);
  fs.writeFileSync(path.join(out, 'mark-transparent-v2.png'), mark);
  for (const [name, size] of [
    ['icon-192.png', 192],
    ['icon-512.png', 512],
    ['apple-touch-icon.png', 180],
  ])
    await sharp(master).resize(size, size).png().toFile(path.join(out, name));
  await sharp(master).resize(1024, 1024).png().toFile(path.join(mobile, 'icon.png'));
  await sharp(master).resize(1024, 1024).png().toFile(path.join(mobile, 'adaptive-icon.png'));
  await sharp(mark).resize(256, 256).png().toFile(path.join(mobile, 'splash-logo.png'));
  await sharp(mark).resize(64, 64).png().toFile(path.join(mobile, 'favicon.png'));
  // Android status icons require a monochrome alpha mask rather than a colour tile.
  const mono = await sharp(mark).resize(96, 96).removeAlpha().raw().toBuffer();
  const rgba = Buffer.alloc(96 * 96 * 4);
  for (let i = 0; i < 96 * 96; i++) {
    const brightness = Math.max(mono[i * 3], mono[i * 3 + 1], mono[i * 3 + 2]);
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = 255;
    rgba[i * 4 + 3] = Math.max(0, Math.min(255, (brightness - 95) * 5));
  }
  await sharp(rgba, { raw: { width: 96, height: 96, channels: 4 } })
    .png()
    .toFile(path.join(mobile, 'notification-icon.png'));
  // Keep the original supplied emblem and wordmark intact over the generated canvas.
  const lockupSource = await sharp(approved).extract({ left: 228, top: 328, width: 740, height: 620 }).removeAlpha().raw().toBuffer();
  const lockupRgba = Buffer.alloc(740 * 620 * 4);
  for (let i = 0; i < 740 * 620; i++) {
    const b = Math.max(lockupSource[i * 3], lockupSource[i * 3 + 1], lockupSource[i * 3 + 2]);
    for (let j = 0; j < 3; j++) lockupRgba[i * 4 + j] = lockupSource[i * 3 + j];
    lockupRgba[i * 4 + 3] = Math.max(0, Math.min(255, (b - 95) * 6));
  }
  const lockup = await sharp(lockupRgba, { raw: { width: 740, height: 620, channels: 4 } })
    .png()
    .toBuffer();
  fs.writeFileSync(path.join(out, 'logo-original.png'), lockup);
  const canvasFile = path.join(root, 'docs/brand/brokeriq-launch-background.png');
  const canvasSize = await sharp(canvasFile).metadata();
  const lockupWidth = Math.round(canvasSize.width * 0.64),
    lockupHeight = Math.round((lockupWidth * 620) / 740);
  await sharp(canvasFile)
    .composite([
      {
        input: await sharp(lockup).resize(lockupWidth).toBuffer(),
        left: Math.round((canvasSize.width - lockupWidth) / 2),
        top: Math.round((canvasSize.height - lockupHeight) / 2),
      },
    ])
    .png()
    .toFile(path.join(mobile, 'splash.png'));
  const data = mark.toString('base64');
  fs.writeFileSync(
    path.join(root, 'apps/web/public/icon.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><image width="256" height="256" href="data:image/png;base64,${data}"/></svg>\n`,
  );
  for (const [name, color] of [
    ['logo-light.svg', '#ffffff'],
    ['logo-dark.svg', '#0f172a'],
  ])
    fs.writeFileSync(
      path.join(out, name),
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 424 96" role="img" aria-label="BrokerIQ"><image width="88" height="88" x="4" y="4" href="data:image/png;base64,${data}"/><text x="108" y="66" font-family="Montserrat,Arial,sans-serif" font-size="55" font-weight="600" letter-spacing="-2" fill="${color}">Broker<tspan fill="#F59E0B">IQ</tspan></text></svg>\n`,
    );
  const files = [
    'apps/mobile/assets/icon.png',
    'apps/mobile/assets/adaptive-icon.png',
    'apps/mobile/assets/favicon.png',
    'apps/mobile/assets/splash-logo.png',
    'apps/mobile/assets/splash.png',
    'apps/mobile/assets/notification-icon.png',
    'apps/web/public/icon.svg',
    ...fs.readdirSync(out).map((x) => 'apps/web/public/brand/' + x),
  ];
  fs.writeFileSync(
    path.join(root, 'docs/brand/assets.json'),
    JSON.stringify(
      {
        reference: 'docs/brand/brokeriq-approved-reference.png',
        referenceSha256: sha(approved),
        master: 'docs/brand/brokeriq-mark-transparent.png',
        masterSha256: sha(transparent),
        generatedFromUserReference: true,
        canonicalMark: 'Transparent ImageGen edit of approved emblem; original reference retained unchanged',
        assets: files.map((file) => ({ file, sha256: sha(path.join(root, file)) })),
      },
      null,
      2,
    ) + '\n',
  );
  console.log('Brand assets prepared:', files.length);
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
