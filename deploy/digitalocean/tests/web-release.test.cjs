const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../ecosystem.config.js'), 'utf8');
const base = '/opt/brokeriq',
  api = base + '/releases/rc-aaaaaaaaaaaa',
  web = base + '/releases/rc-bbbbbbbbbbbb';
function config(pin, verified = true) {
  const context = {
    module: { exports: {} },
    require: () => ({
      existsSync: (p) => p === base + '/current' || (p === base + '/web-release.json' && !!pin) || (p === web + '/.web-build-complete' && verified),
      realpathSync: (p) => (p === base + '/current' ? api : p),
      readFileSync: (p) => (p === base + '/web-release.json' ? JSON.stringify(pin) : ''),
    }),
  };
  vm.runInNewContext(source, context);
  return context.module.exports.apps;
}
test('a paired Web pin changes only the Web process target', () => {
  const apps = config({ apiRelease: api, webRelease: web });
  assert.equal(apps.find((a) => a.name === 'brokeriq-web').cwd, web + '/apps/web');
  assert.equal(apps.find((a) => a.name === 'brokeriq-api').cwd, api + '/apps/api');
});
test('no override and a later full release both use the current release', () => {
  for (const pin of [null, { apiRelease: base + '/releases/rc-cccccccccccc', webRelease: web }]) {
    assert.equal(config(pin).find((a) => a.name === 'brokeriq-web').cwd, api + '/apps/web');
  }
});
test('unverified builds and paths outside BrokerIQ are rejected', () => {
  assert.throws(() => config({ apiRelease: api, webRelease: web }, false), /Verified Web release required/);
  assert.throws(() => config({ apiRelease: api, webRelease: '/tmp/other-app' }), /Invalid Web release pin/);
});
