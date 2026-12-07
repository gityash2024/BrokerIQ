#!/usr/bin/env python3
"""Apply reviewed Sharing migrations only to an authenticated local scratch restore.

Never starts an application, loads production configuration, seeds, or touches a
remote database. This is migration preservation evidence, not a recovery drill.
"""
import argparse
import datetime
import getpass
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess

MIGRATIONS = {
    '20261207120000_inventory_sector_delegations': '97f18656f1cd077ecf93bbd11a6b692ef8474b3491cd9dc4bf3cb7b88615e4b5',
    '20261207140000_inventory_individual_access_mode': 'bb8021f46a04ffc2c0e22acc76271091045c5d67065fce1f6934a0227228bbb3',
    '20261207160000_inventory_half_media_privacy': '8a2db983e95d9df69cc621ba8efd768780a57b81b816b1296130425c1959cf49',
    '20261207163000_inventory_privacy_invalidation': 'f20f8e928ddb2254d0f7398092f29a37d45570f8fe67ae11d5605fe125cf5b25',
}
NEW_TABLES = {'InventorySectorDelegation', 'InventorySectorAccessItem', 'InventoryHalfMedia'}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--proof', required=True, type=Path)
    parser.add_argument('--manifest', required=True, type=Path)
    parser.add_argument('--database', required=True)
    parser.add_argument('--commit', required=True)
    parser.add_argument('--output', required=True, type=Path)
    parser.add_argument('--pg-port', type=int, default=5432)
    args = parser.parse_args()
    if not re.fullmatch(r'brokeriq_restore_[a-z0-9_]+', args.database) or not 1024 <= args.pg_port <= 65535:
        raise RuntimeError('A local BrokerIQ scratch restore is required')
    if not re.fullmatch(r'[a-f0-9]{40}', args.commit) or args.output.exists():
        raise RuntimeError('A full source pin and new evidence path are required')
    root = Path(__file__).resolve().parents[1]
    pin = subprocess.check_output(['git', '-C', str(root), 'rev-parse', 'HEAD'], text=True).strip()
    if pin != args.commit:
        raise RuntimeError('Rehearsal source differs from requested pin')
    proof = json.loads(args.proof.read_text())
    manifest = json.loads(args.manifest.read_text())
    if (proof.get('result') != 'VERIFIED_SCRATCH_RESTORE_NO_APPLICATION_STARTED'
            or proof.get('database') != args.database or proof.get('dumpSha256') != manifest.get('dumpSha256')
            or proof.get('snapshotStartedAt') != manifest.get('startedAt')
            or proof.get('tablesVerified') != len(manifest.get('database', []))):
        raise RuntimeError('Actual verified restore proof does not match the snapshot')
    folder = root / 'apps/api/prisma/migrations'
    expected = {p.name: hashlib.sha256((p / 'migration.sql').read_bytes()).hexdigest() for p in folder.iterdir() if p.is_dir()}
    if any(expected.get(name) != digest for name, digest in MIGRATIONS.items()):
        raise RuntimeError('Reviewed migration hash mismatch')
    # Explicitly discard all inherited PG/application/provider configuration.
    env = {key: os.environ[key] for key in ('PATH', 'HOME', 'TMPDIR') if key in os.environ}
    env.update(PGHOST='127.0.0.1', PGPORT=str(args.pg_port), PGUSER=getpass.getuser(), PGDATABASE=args.database,
               JOBS_ENABLED='false', CI='1', DATABASE_URL=f'postgresql://{getpass.getuser()}@127.0.0.1:{args.pg_port}/{args.database}')

    def sql(command):
        result = subprocess.run(['psql', '-XAt', '-v', 'ON_ERROR_STOP=1', '-c', command], env=env, capture_output=True, text=True)
        if result.returncode:
            raise RuntimeError('Scratch SQL verification failed; no application was started')
        return result.stdout.strip().splitlines()[-1]

    def digest(table, omit=(), exclude_new_history=False):
        quoted = '"' + table.replace('"', '""') + '"'
        value = 'to_jsonb(t)'
        if omit:
            value += ' - ARRAY[' + ','.join("'" + name + "'" for name in omit) + ']::text[]'
        where = ''
        if exclude_new_history:
            where = ' WHERE migration_name NOT IN (' + ','.join("'" + name + "'" for name in MIGRATIONS) + ')'
        return json.loads(sql("SET TIME ZONE 'UTC'; SELECT json_build_object('count', count(*)::text, 'digest', md5(COALESCE(string_agg(md5((" + value + ")::text), '' ORDER BY md5((" + value + ")::text)), ''))) FROM " + quoted + ' t' + where))

    tables = json.loads(sql("SELECT json_agg(tablename ORDER BY tablename) FROM pg_tables WHERE schemaname='public'"))
    if set(tables) != {row['table'] for row in manifest['database']} or set(tables) & NEW_TABLES:
        raise RuntimeError('Scratch database must still match the unmigrated backup')
    for row in manifest['database']:
        if digest(row['table']) != {key: row[key] for key in ('count', 'digest')}:
            raise RuntimeError('Scratch contents differ before migration: ' + row['table'])
    old_history = json.loads(sql('SELECT json_agg(row_to_json(t)) FROM (SELECT migration_name,checksum,finished_at,rolled_back_at FROM "_prisma_migrations") t'))
    applied = {row['migration_name']: row['checksum'] for row in old_history if row['finished_at'] and not row['rolled_back_at']}
    if set(applied) != set(expected) - set(MIGRATIONS) or any(expected.get(name) != checksum for name, checksum in applied.items()):
        raise RuntimeError('Backup migration baseline does not match exactly four pending reviewed migrations')
    migrate = subprocess.run(['pnpm', '--filter', '@brokeriq/api', 'exec', 'prisma', 'migrate', 'deploy'], cwd=root, env=env, capture_output=True, text=True)
    if migrate.returncode:
        raise RuntimeError('Scratch migration failed; database retained for diagnosis')
    for row in manifest['database']:
        table = row['table']
        omitted = ('privacyRevision',) if table == 'InventoryItem' else ('accessMode',) if table == 'InventoryDetailAccess' else ()
        if digest(table, omitted, table == '_prisma_migrations') != {key: row[key] for key in ('count', 'digest')}:
            raise RuntimeError('Existing data changed during additive migrations: ' + table)
    for table in NEW_TABLES:
        if digest(table)['count'] != '0':
            raise RuntimeError('Unexpected rows in new Sharing tables')
    checks = json.loads(sql('''SELECT json_build_object(
      'invalidLegacyModes',(SELECT count(*) FROM "InventoryDetailAccess" WHERE "accessMode" IS DISTINCT FROM 'FULL'),
      'invalidPrivacyRevisions',(SELECT count(*) FROM "InventoryItem" WHERE "privacyRevision" IS DISTINCT FROM 1),
      'triggers',(SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgname IN ('brokeriq_inventory_privacy_revision','brokeriq_inventory_contact_privacy_revision')),
      'modeConstraint',(SELECT count(*) FROM pg_constraint WHERE conname='InventoryDetailAccess_accessMode_check'))'''))
    if checks != {'invalidLegacyModes': 0, 'invalidPrivacyRevisions': 0, 'triggers': 2, 'modeConstraint': 1}:
        raise RuntimeError('Sharing defaults, constraints or privacy triggers differ')
    history = json.loads(sql('SELECT json_agg(row_to_json(t)) FROM (SELECT migration_name,checksum,finished_at,rolled_back_at FROM "_prisma_migrations") t'))
    live = [row for row in history if not row['rolled_back_at']]
    if len(live) != len(expected) or any(not row['finished_at'] or expected.get(row['migration_name']) != row['checksum'] for row in live):
        raise RuntimeError('Final migration history differs from pinned source')
    report = {'result': 'SHARING_SCRATCH_MIGRATIONS_PRESERVED', 'commit': args.commit, 'scratchDatabase': args.database,
              'backupDumpSha256': proof['dumpSha256'], 'backupVerifiedAt': proof['verifiedAt'], 'existingRowsPreserved': True,
              'originalTablesVerified': len(tables), 'newTablesEmpty': sorted(NEW_TABLES), 'migrations': MIGRATIONS,
              'checks': checks, 'applicationStarted': False, 'recoveryDrill': 'NOT_RUN',
              'verifiedAt': datetime.datetime.now(datetime.timezone.utc).isoformat()}
    args.output.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, indent=2) + '\n')
    args.output.chmod(0o600)
    print(json.dumps(report))


if __name__ == '__main__':
    main()
