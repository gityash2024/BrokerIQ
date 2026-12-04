#!/usr/bin/env node
// Deterministic sizes and containers from the approved ImageGen master. No new drawing.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const sharp = require(path.join(root, 'node_modules/.pnpm/sharp@0.34.5/node_modules/sharp'));
const input = path.join(root, 'docs/brand/brokeriq-app-icon-master.png');
const out = path.join(root, 'apps/web/public/brand');
const mobile = path.join(root, 'apps/mobile/assets');
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const m = await sharp(input).metadata();
  if (!m.width || m.width !== m.height) throw Error('Square master required');
  // The full master retains the adaptive-mask safe margin. UI marks use a closer crop.
  const mark = await sharp(input).extract({ left: Math.round(m.width * .19), top: Math.round(m.height * .18), width: Math.round(m.width * .62), height: Math.round(m.height * .62) }).resize(256, 256).png().toBuffer();
  fs.writeFileSync(path.join(out, 'mark.png'), mark);
  for (const [name, size] of [['icon-192.png',192],['icon-512.png',512],['apple-touch-icon.png',180]]) await sharp(input).resize(size,size).png().toFile(path.join(out,name));
  await sharp(input).resize(1024,1024).png().toFile(path.join(mobile,'icon.png'));
  await sharp(input).resize(1024,1024).png().toFile(path.join(mobile,'adaptive-icon.png'));
  await sharp(mark).resize(256,256).png().toFile(path.join(mobile,'splash-logo.png'));
  await sharp(mark).resize(64,64).png().toFile(path.join(mobile,'favicon.png'));
  // Android status icons require a monochrome alpha mask rather than a colour tile.
  const mono = await sharp(mark).resize(96,96).removeAlpha().raw().toBuffer();
  const rgba = Buffer.alloc(96*96*4);
  for (let i=0;i<96*96;i++) { const brightness=Math.max(mono[i*3],mono[i*3+1],mono[i*3+2]); rgba[i*4]=rgba[i*4+1]=rgba[i*4+2]=255; rgba[i*4+3]=Math.max(0,Math.min(255,(brightness-95)*5)); }
  await sharp(rgba,{raw:{width:96,height:96,channels:4}}).png().toFile(path.join(mobile,'notification-icon.png'));
  const data = mark.toString('base64');
  fs.writeFileSync(path.join(root,'apps/web/public/icon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><image width="256" height="256" href="data:image/png;base64,${data}"/></svg>\n`);
  for (const [name,color] of [['logo-light.svg','#ffffff'],['logo-dark.svg','#0f172a']]) fs.writeFileSync(path.join(out,name), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 424 96" role="img" aria-label="BrokerIQ"><image width="88" height="88" x="4" y="4" href="data:image/png;base64,${data}"/><text x="108" y="66" font-family="Montserrat,Arial,sans-serif" font-size="55" font-weight="600" letter-spacing="-2" fill="${color}">Broker<tspan fill="#F59E0B">IQ</tspan></text></svg>\n`);
  const files = ['apps/mobile/assets/icon.png','apps/mobile/assets/adaptive-icon.png','apps/mobile/assets/favicon.png','apps/mobile/assets/splash-logo.png','apps/mobile/assets/splash.png','apps/mobile/assets/notification-icon.png','apps/web/public/icon.svg',...fs.readdirSync(out).map(x=>'apps/web/public/brand/'+x)];
  fs.writeFileSync(path.join(root,'docs/brand/assets.json'),JSON.stringify({reference:'docs/brand/brokeriq-approved-reference.png',referenceSha256:sha(path.join(root,'docs/brand/brokeriq-approved-reference.png')),master:'docs/brand/brokeriq-app-icon-master.png',masterSha256:sha(input),generatedFromUserReference:true,assets:files.map(file=>({file,sha256:sha(path.join(root,file))}))},null,2)+'\n');
  console.log('Brand assets prepared:',files.length);
})().catch(e=>{console.error(e);process.exitCode=1});
