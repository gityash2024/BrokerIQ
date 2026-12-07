#!/usr/bin/env python3
"""Verify encrypted archive/media and restore only into a new local scratch database.
No API/worker is started and no stored credential is decrypted for application use.
"""
import argparse
import getpass
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile
from datetime import datetime, timezone

parser = argparse.ArgumentParser()
parser.add_argument('archive', type=Path)
parser.add_argument('--identity', type=Path, required=True)
parser.add_argument('--database', required=True)
parser.add_argument('--base-archive', type=Path, action='append', default=[], help='Repeat in oldest-to-newest order for the complete encrypted base/delta chain; fresh manifest/dump always come from the main archive')
parser.add_argument('--base-identity', type=Path, action='append', default=[], help='Repeat once per --base-archive in the same order; if omitted, --identity decrypts every archive')
parser.add_argument('--pg-port', type=int, default=5432, help='Local scratch PostgreSQL port')
args = parser.parse_args()
if not 1024 <= args.pg_port <= 65535:
    raise SystemExit('Invalid local scratch PostgreSQL port')
if not re.fullmatch(r'brokeriq_restore_[a-z0-9_]+', args.database):
    raise SystemExit('Only a new BrokerIQ scratch database is permitted')
archive = args.archive.resolve()
if not archive.is_file() or not archive.name.endswith('.tar.age'):
    raise SystemExit('An existing encrypted backup is required')
if args.base_identity and len(args.base_identity) != len(args.base_archive):
    raise SystemExit('Provide exactly one --base-identity per --base-archive, in the same order')
archives = [base.resolve() for base in args.base_archive] + [archive]
if len(set(archives)) != len(archives):
    raise SystemExit('Encrypted backup chain must not repeat an archive')
identities = ([identity.resolve() for identity in args.base_identity] if args.base_identity else [args.identity.resolve()] * len(args.base_archive)) + [args.identity.resolve()]
if any(not source.is_file() or not source.name.endswith('.tar.age') for source in archives):
    raise SystemExit('Encrypted backup chain is incomplete')
if any(not identity.is_file() for identity in identities):
    raise SystemExit('An identity file is missing from the encrypted backup chain')
# PGHOSTADDR can override PGHOST; no inherited libpq setting may redirect a restore.
env = {key: value for key, value in os.environ.items() if not key.startswith('PG')}
env.update(PGHOST='127.0.0.1', PGPORT=str(args.pg_port), PGUSER=getpass.getuser(), PGDATABASE=args.database)

with tempfile.TemporaryDirectory(prefix='brokeriq-restore-', dir=archive.parent) as temporary:
    os.chmod(temporary, 0o700)
    dump = Path(temporary) / 'database.dump'
    manifest = None
    media = {}
    fresh_media = set()
    archive_hashes = []
    for source_archive, identity in zip(archives, identities, strict=True):
        with source_archive.open('rb') as stream:
            archive_hashes.append({'archive': source_archive.name, 'sha256': hashlib.file_digest(stream, 'sha256').hexdigest()})
        current = source_archive == archive
        decrypt = subprocess.Popen(['age', '--decrypt', '-i', str(identity), str(source_archive)], stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            with tarfile.open(fileobj=decrypt.stdout, mode='r|') as tar:
                for item in tar:
                    if not item.isfile():
                        continue
                    source = tar.extractfile(item)
                    digest = hashlib.sha256()
                    output = None
                    data = bytearray() if current and item.name.endswith('/manifest.json') else None
                    if current and item.name.endswith('/database.dump'):
                        output = dump.open('xb')
                        dump.chmod(0o600)
                    try:
                        while chunk := source.read(1024 * 1024):
                            digest.update(chunk)
                            if output:
                                output.write(chunk)
                            if data is not None:
                                data.extend(chunk)
                                if len(data) > 4 * 1024 * 1024:
                                    raise RuntimeError('Manifest exceeds expected size')
                    finally:
                        if output:
                            output.close()
                    if item.name.startswith('storage/'):
                        if '..' in Path(item.name).parts:
                            raise RuntimeError('Unsafe media path')
                        media[item.name] = {'sha256': digest.hexdigest(), 'bytes': item.size}
                        if current:
                            fresh_media.add(item.name)
                    elif data is not None:
                        manifest = json.loads(data)
            # Drain every age stream so its authenticated final chunk is checked.
            for _ in iter(lambda: decrypt.stdout.read(1024 * 1024), b''):
                pass
            _, error = decrypt.communicate()
            if decrypt.returncode:
                raise RuntimeError('Encrypted backup authentication failed')
        finally:
            if decrypt.poll() is None:
                decrypt.kill()
                decrypt.wait()
    if not manifest or not dump.is_file():
        raise RuntimeError('Backup is incomplete')
    with dump.open('rb') as stream:
        actual_dump_hash = hashlib.file_digest(stream, 'sha256').hexdigest()
    if actual_dump_hash != manifest['dumpSha256']:
        raise RuntimeError('Database dump checksum mismatch')
    expected = {f['path']: {'sha256': f['sha256'], 'bytes': f['bytes']} for f in manifest['files']}
    if any(media.get(name) != value for name, value in expected.items()) or fresh_media - expected.keys():
        raise RuntimeError('Media checksum/count mismatch; no restore acceptance')
    # A retained base may contain files deleted since its snapshot; the fresh manifest defines current media.
    media = {name: media[name] for name in expected}
    existing = subprocess.run(['psql', '-XAt', '-d', 'postgres', '-c', "SELECT 1 FROM pg_database WHERE datname='" + args.database + "'"], env=env, capture_output=True, text=True, check=True)
    if existing.stdout.strip():
        raise RuntimeError('Scratch database already exists; refusing overwrite')
    subprocess.run(['createdb', args.database], env=env, check=True)
    restore = subprocess.run(['pg_restore', '--no-owner', '--no-privileges', '--exit-on-error', '--single-transaction', '--dbname=' + args.database, str(dump)], env=env, capture_output=True)
    if restore.returncode:
        raise RuntimeError('Scratch restore failed; database retained for diagnosis')
    for expected_table in manifest['database']:
        table = '"' + expected_table['table'].replace('"', '""') + '"'
        sql = "SET TIME ZONE 'UTC'; SELECT json_build_object('count', count(*)::text, 'digest', md5(COALESCE(string_agg(md5(to_jsonb(t)::text), '' ORDER BY md5(to_jsonb(t)::text)), ''))) FROM " + table + ' t'
        result = subprocess.run(['psql', '-XAt', '-c', sql], env=env, capture_output=True, text=True, check=True)
        row = json.loads(result.stdout.strip().splitlines()[-1])
        if row['count'] != expected_table['count'] or row['digest'] != expected_table['digest']:
            raise RuntimeError('Restored table count/digest mismatch: ' + expected_table['table'])
    has_private = subprocess.run(['psql', '-XAt', '-c', "SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='KycDocument' AND column_name='privateKey'"], env=env, capture_output=True, text=True, check=True).stdout.strip() == '1'
    private_count = int(subprocess.run(['psql', '-XAt', '-c', 'SELECT count(*) FROM "KycDocument" WHERE "privateKey" IS NOT NULL'], env=env, capture_output=True, text=True, check=True).stdout.strip()) if has_private else 0
    report = {'archive': archive.name, 'archiveChain': archive_hashes, 'database': args.database, 'snapshotStartedAt': manifest['startedAt'], 'verifiedAt': datetime.now(timezone.utc).isoformat(), 'privateKycDocuments': private_count, 'tablesVerified': len(manifest['database']), 'mediaFilesVerified': len(media), 'mediaBytesVerified': sum(f['bytes'] for f in media.values()), 'dumpSha256': actual_dump_hash, 'result': 'VERIFIED_SCRATCH_RESTORE_NO_APPLICATION_STARTED'}
    output = archive.with_suffix('.verified.json')
    output.write_text(json.dumps(report, indent=2))
    output.chmod(0o600)
    print(json.dumps(report))
