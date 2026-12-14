#!/usr/bin/env node
// Explicit scratch/live modes. No app, provider, seed, restore, service stop or rollback is performed.
const fs = require('node:fs');
const path = require('node:path');
const cp = require('node:child_process');
const os = require('node:os');
const c = require('./contract.cjs');
const HISTORY_SQL = 'SELECT migration_name,checksum,finished_at,rolled_back_at FROM "_prisma_migrations"';
function baselineFiles(root) {
  const prefix = 'apps/api/prisma/migrations/';
  const names = cp
    .execFileSync('git', ['-C', root, 'ls-tree', '-r', '--name-only', c.BASELINE, '--', prefix], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .filter((name) => name.endsWith('/migration.sql'));
  return Object.fromEntries(
    names.map((name) => [name.slice(prefix.length).split('/')[0], c.sha(cp.execFileSync('git', ['-C', root, 'show', c.BASELINE + ':' + name]))]),
  );
}
function scratchEnv(database, port) {
  c.assert(
    /^brokeriq_restore_[a-z0-9_]+$/.test(database || '') && Number.isInteger(port) && port >= 1024 && port <= 65535,
    'New local scratch database required',
  );
  const username = encodeURIComponent(os.userInfo().username);
  return {
    PATH: process.env.PATH,
    ...(process.env.HOME ? { HOME: process.env.HOME } : {}),
    JOBS_ENABLED: 'false',
    CI: '1',
    DATABASE_URL: `postgresql://${username}@127.0.0.1:${port}/${database}?connection_limit=1`,
  };
}
async function run({ mode, pin, root, backupProof, backupManifest, dumpHash, output, scratchProof, database, port }) {
  c.assert(
    /^[a-f0-9]{40}$/.test(pin || '') && pin !== c.BASELINE && path.isAbsolute(root) && path.isAbsolute(output) && !fs.existsSync(output),
    'Exact new source pin and unused absolute output path required',
  );
  c.assert(cp.execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() === pin, 'Source pin differs');
  const previous = baselineFiles(root),
    expected = c.migrationFiles(root);
  c.assertDelta(previous, expected);
  const backup = c.readJSON(backupProof),
    manifest = c.readJSON(backupManifest);
  c.assertBackup(backup, manifest, dumpHash);
  const live = mode === '--apply-reviewed-live';
  c.assert(live || mode === '--rehearse-local', 'Explicit scratch or reviewed live mode required');
  if (live) {
    c.assert(
      root === c.releaseRoot(pin) && fs.realpathSync(c.BASE + '/current') === c.releaseRoot(c.BASELINE),
      'Current release must remain Build142 during migration',
    );
    c.verifyManifest(root, pin);
    c.assertRehearsal(c.readJSON(scratchProof), pin, backup, manifest);
    c.assertPreviousProcesses(await c.withPM2((call) => call('list')));
    await c.requireMaintenance();
  } else c.assert(database === backup.database, 'Scratch restore database differs');
  const env = live ? c.privateEnv() : scratchEnv(database, port);
  const url = new URL(env.DATABASE_URL);
  url.searchParams.set('connection_limit', '1');
  const { PrismaClient } = require(root + '/apps/api/node_modules/@prisma/client');
  const db = new PrismaClient({ datasources: { db: { url: url.toString() } }, log: [] });
  let locked = false,
    migrated = false;
  const startedAt = new Date().toISOString();
  try {
    await db.$executeRawUnsafe("SET TIME ZONE 'UTC'");
    const [lock] = await db.$queryRawUnsafe('SELECT pg_try_advisory_lock(91214143) AS acquired');
    c.assert(lock.acquired === true, 'Another marketplace migration owns the lock');
    locked = true;
    const tables = (await db.$queryRawUnsafe("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).map((row) => row.tablename);
    c.assert(
      c.NEW_TABLES.every((table) => !tables.includes(table)) && JSON.stringify(tables) === JSON.stringify(manifest.database.map((row) => row.table).sort()),
      'Unmigrated table catalog differs from verified backup',
    );
    c.assertHistory(previous, await db.$queryRawUnsafe(HISTORY_SQL));
    const before = {};
    for (const table of tables) [before[table]] = await db.$queryRawUnsafe(c.digestSQL(table));
    if (!live) c.assertPreserved(Object.fromEntries(manifest.database.map((row) => [row.table, { count: row.count, digest: row.digest }])), before);
    if (live) await c.requireMaintenance();
    const result = cp.spawnSync(
      process.execPath,
      [root + '/apps/api/node_modules/prisma/build/index.js', 'migrate', 'deploy', '--schema', root + '/apps/api/prisma/schema.prisma'],
      { cwd: root + '/apps/api', env, encoding: 'utf8', timeout: 120000, maxBuffer: 1048576 },
    );
    c.assert(result.status === 0, 'Prisma migrate deploy failed; retain database for diagnosis');
    migrated = true;
    c.assertHistory(expected, await db.$queryRawUnsafe(HISTORY_SQL));
    const afterTables = (await db.$queryRawUnsafe("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).map((row) => row.tablename);
    c.assert(JSON.stringify(afterTables) === JSON.stringify([...tables, ...c.NEW_TABLES].sort()), 'Unexpected table creation/removal');
    const after = {};
    for (const table of tables) [after[table]] = await db.$queryRawUnsafe(c.digestSQL(table, true));
    c.assertPreserved(before, after);
    const [{ checks }] = await db.$queryRawUnsafe(c.CHECKS_SQL);
    c.assertChecks(checks);
    if (live) await c.requireMaintenance();
    const proof = {
      result: live ? 'MARKETPLACE_LIVE_MIGRATIONS_PRESERVED' : 'MARKETPLACE_SCRATCH_MIGRATIONS_PRESERVED',
      commit: pin,
      baselineCommit: c.BASELINE,
      scratchDatabase: backup.database,
      backupDumpSha256: backup.dumpSha256,
      backupVerifiedAt: backup.verifiedAt,
      originalTablesVerified: tables.length,
      existingRowsPreserved: true,
      applicationStarted: false,
      prismaHistoryVerified: true,
      migrations: c.MIGRATIONS,
      checks,
      startedAt,
      verifiedAt: new Date().toISOString(),
    };
    fs.writeFileSync(output, JSON.stringify(proof, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
    console.log(JSON.stringify(proof));
  } catch {
    throw Error(
      'MARKETPLACE_MIGRATION_NOT_ACCEPTED: retain database/schema for diagnosis; no app, seed, provider, restore or downgrade was started. Applied-complete=' +
        migrated,
    );
  } finally {
    if (locked) await db.$queryRawUnsafe('SELECT pg_advisory_unlock(91214143)').catch(() => {});
    await db.$disconnect();
  }
}
module.exports = { baselineFiles, scratchEnv, run };
if (require.main === module) {
  const [mode, pin, backupDir, output, scratchProof, database, rawPort] = process.argv.slice(2);
  if (mode === '--apply-reviewed-live' && process.env.BROKERIQ_MARKETPLACE_LOCKED !== '1') {
    const result = cp.spawnSync('flock', ['-n', c.BASE + '/activation.lock', process.execPath, __filename, ...process.argv.slice(2)], {
      env: { ...process.env, BROKERIQ_MARKETPLACE_LOCKED: '1' },
      stdio: 'inherit',
    });
    process.exitCode = result.status ?? 1;
  } else {
    try {
      c.assert(mode === '--rehearse-local' || /^\/opt\/brokeriq\/backups\/production-\d{8}T\d{6}Z$/.test(backupDir || ''), 'Scoped server backup required');
      c.assert(path.isAbsolute(backupDir), 'Absolute backup path required');
      const dump = path.join(backupDir, 'database.dump');
      // Local off-host archive verification already authenticates the dump; server verifies actual retained bytes again.
      const manifest = c.readJSON(path.join(backupDir, 'manifest.json'));
      run({
        mode,
        pin,
        root: mode === '--rehearse-local' ? path.resolve(process.env.BROKERIQ_REHEARSAL_SOURCE_ROOT || path.resolve(__dirname, '../..')) : c.releaseRoot(pin),
        backupProof: path.join(backupDir, 'offhost-restore-proof.json'),
        backupManifest: path.join(backupDir, 'manifest.json'),
        dumpHash: mode === '--rehearse-local' ? manifest.dumpSha256 : c.sha(fs.readFileSync(dump)),
        output,
        scratchProof,
        database,
        port: Number(rawPort),
      }).catch((error) => {
        console.error(error.message);
        process.exitCode = 1;
      });
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}
