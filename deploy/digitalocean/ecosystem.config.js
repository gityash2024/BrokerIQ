// pm2 apps for BrokerIQ. Both run on BrokerIQ's own Node 22 (not the server's global Node).
const fs = require('fs');
const BASE = '/opt/brokeriq';
const APP = fs.existsSync(`${BASE}/current`) ? fs.realpathSync(`${BASE}/current`) : `${BASE}/app`;
const NODE = `${BASE}/runtime/node/bin/node`;
// A Web-only release is valid only while the API stays on its paired release.
// A later full release automatically ignores this older override.
function webApp() {
  const file = `${BASE}/web-release.json`;
  if (!fs.existsSync(file)) return APP;
  const pin = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (pin.apiRelease !== APP) return APP;
  if (!/^\/opt\/brokeriq\/releases\/rc-[a-f0-9]{12}$/.test(pin.webRelease)) throw new Error('Invalid Web release pin');
  const root = fs.realpathSync(pin.webRelease);
  if (root !== pin.webRelease || !fs.existsSync(`${root}/.web-build-complete`)) throw new Error('Verified Web release required');
  return root;
}
const WEB_APP = webApp();

function loadEnv(file) {
  const out = {};
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

const common = {
  interpreter: NODE,
  exec_mode: 'fork',
  instances: 1,
  autorestart: true,
  time: true,
  kill_timeout: 10000,
  restart_delay: 3000,
  max_restarts: 50,
};

module.exports = {
  apps: [
    {
      ...common,
      name: 'brokeriq-api',
      cwd: `${APP}/apps/api`,
      script: 'dist/src/main.js',
      env: { WATCHDOG_INCIDENTS_FILE: `${BASE}/logs/incidents.log`, ...loadEnv(`${BASE}/secrets/api.env`) },
      max_memory_restart: '1200M',
      out_file: `${BASE}/logs/api.out.log`,
      error_file: `${BASE}/logs/api.err.log`,
    },
    {
      ...common,
      name: 'brokeriq-web',
      cwd: `${WEB_APP}/apps/web`,
      script: 'node_modules/next/dist/bin/next',
      args: `start -H 127.0.0.1 -p ${loadEnv(`${BASE}/secrets/web.env`).PORT || 3101}`,
      env: { NODE_ENV: 'production', ...loadEnv(`${BASE}/secrets/web.env`) },
      max_memory_restart: '900M',
      out_file: `${BASE}/logs/web.out.log`,
      error_file: `${BASE}/logs/web.err.log`,
    },
  ],
};
