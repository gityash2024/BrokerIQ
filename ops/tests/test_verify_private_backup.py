"""Encrypted-chain acceptance with real age and isolated database-command doubles.

No PostgreSQL connection, business snapshot, application or provider is used.
"""
import hashlib
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest


VERIFIER = Path(__file__).resolve().parents[1] / 'verify-private-backup.py'


@unittest.skipUnless(shutil.which('age') and shutil.which('age-keygen'), 'age tools required')
class EncryptedBackupChainTest(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix='brokeriq-chain-test-')
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.keys = []
        self.recipients = []
        for index in range(3):
            key = self.root / f'key-{index}.txt'
            subprocess.run(['age-keygen', '-o', str(key)], check=True, capture_output=True)
            self.keys.append(key)
            self.recipients.append(subprocess.check_output(['age-keygen', '-y', str(key)], text=True).strip())
        self.bin = self.root / 'bin'
        self.bin.mkdir()
        # These doubles only record whether authentication completed before any DB action.
        executable = f'#!{sys.executable}\n'
        executable += "import os, pathlib, sys\n"
        executable += "if os.environ.get('PGHOST') != '127.0.0.1' or 'PGHOSTADDR' in os.environ or 'PGSERVICE' in os.environ: sys.exit(10)\n"
        executable += "with open(os.environ['CHAIN_TEST_TRACE'], 'a') as trace: trace.write(pathlib.Path(sys.argv[0]).name + '\\n')\n"
        executable += "if pathlib.Path(sys.argv[0]).name == 'psql' and 'SELECT 1 FROM pg_database' not in sys.argv[-1]: print('0')\n"
        executable += "if pathlib.Path(sys.argv[0]).name == 'pg_restore' and pathlib.Path(sys.argv[-1]).read_bytes() != b'fresh-dump': sys.exit(9)\n"
        for name in ('psql', 'createdb', 'pg_restore'):
            command = self.bin / name
            command.write_text(executable)
            command.chmod(0o700)
        self.trace = self.root / 'db-commands.txt'

    def archive(self, name, files, key=0):
        buffer = io.BytesIO()
        with tarfile.open(fileobj=buffer, mode='w') as tar:
            for path, contents in files.items():
                entry = tarfile.TarInfo(path)
                entry.size = len(contents)
                tar.addfile(entry, io.BytesIO(contents))
        output = self.root / (name + '.tar.age')
        subprocess.run(['age', '-r', self.recipients[key], '-o', str(output)], input=buffer.getvalue(), check=True, capture_output=True)
        return output

    def fresh(self, expected, files=None, key=2):
        manifest = {
            'startedAt': '2026-12-07T16:42:07.000Z',
            'dumpSha256': hashlib.sha256(b'fresh-dump').hexdigest(),
            'database': [],
            'files': [{'path': name, 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()} for name, data in expected.items()],
        }
        return self.archive('fresh', {
            'backups/fresh/database.dump': b'fresh-dump',
            'backups/fresh/manifest.json': json.dumps(manifest).encode(),
            **(files or {}),
        }, key)

    def verify(self, archive, *options, key=2):
        return subprocess.run([
            sys.executable, str(VERIFIER), str(archive), '--identity', str(self.keys[key]),
            '--database', 'brokeriq_restore_chain_test', *map(str, options),
        ], env={**os.environ, 'PATH': str(self.bin) + os.pathsep + os.environ['PATH'], 'CHAIN_TEST_TRACE': str(self.trace),
                'PGHOSTADDR': '192.0.2.1', 'PGSERVICE': 'unrelated-service'}, capture_output=True, text=True)

    def test_three_rotated_archives_use_ordered_media_and_only_fresh_dump(self):
        base = self.archive('base', {'storage/retained': b'base', 'storage/replaced': b'old', 'storage/deleted': b'stale'})
        delta = self.archive('delta', {'storage/replaced': b'new', 'storage/from-delta': b'delta'}, key=1)
        fresh = self.fresh({'storage/retained': b'base', 'storage/replaced': b'new', 'storage/from-delta': b'delta', 'storage/fresh': b'fresh'}, {'storage/fresh': b'fresh'})
        result = self.verify(fresh, '--base-archive', base, '--base-identity', self.keys[0], '--base-archive', delta, '--base-identity', self.keys[1])
        self.assertEqual(result.returncode, 0, result.stderr)
        report = json.loads(result.stdout)
        self.assertEqual([entry['archive'] for entry in report['archiveChain']], [base.name, delta.name, fresh.name])
        self.assertEqual(report['mediaFilesVerified'], 4)
        self.assertEqual(report['result'], 'VERIFIED_SCRATCH_RESTORE_NO_APPLICATION_STARTED')
        self.assertIn('pg_restore', self.trace.read_text())

    def test_single_base_without_identity_keeps_existing_same_key_behavior(self):
        base = self.archive('base', {'storage/retained': b'base'})
        fresh = self.fresh({'storage/retained': b'base'}, key=0)
        result = self.verify(fresh, '--base-archive', base, key=0)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_wrong_order_missing_base_and_wrong_identity_never_reach_database(self):
        base = self.archive('base', {'storage/retained': b'base', 'storage/replaced': b'old'})
        delta = self.archive('delta', {'storage/replaced': b'new'}, key=1)
        fresh = self.fresh({'storage/retained': b'base', 'storage/replaced': b'new'})
        cases = [
            ['--base-archive', delta, '--base-identity', self.keys[1]],
            ['--base-archive', delta, '--base-identity', self.keys[1], '--base-archive', base, '--base-identity', self.keys[0]],
            ['--base-archive', base, '--base-identity', self.keys[1], '--base-archive', delta, '--base-identity', self.keys[1]],
        ]
        for options in cases:
            with self.subTest(options=options):
                self.assertNotEqual(self.verify(fresh, *options).returncode, 0)
                self.assertFalse(self.trace.exists())

    def test_missing_pair_duplicate_and_missing_file_fail_before_database(self):
        base = self.archive('base', {'storage/retained': b'base'})
        delta = self.archive('delta', {}, key=1)
        fresh = self.fresh({'storage/retained': b'base'})
        cases = [
            ['--base-archive', base, '--base-archive', delta, '--base-identity', self.keys[0]],
            ['--base-identity', self.keys[0]],
            ['--base-archive', base, '--base-archive', base],
            ['--base-archive', self.root / 'missing.tar.age'],
            ['--base-archive', base, '--base-identity', self.root / 'missing.key'],
        ]
        for options in cases:
            with self.subTest(options=options):
                self.assertNotEqual(self.verify(fresh, *options).returncode, 0)
                self.assertFalse(self.trace.exists())

    def test_truncated_older_archive_is_authenticated_before_database(self):
        base = self.archive('base', {'storage/retained': b'base'})
        base.write_bytes(base.read_bytes()[:-1])
        fresh = self.fresh({'storage/retained': b'base'})
        result = self.verify(fresh, '--base-archive', base, '--base-identity', self.keys[0])
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(self.trace.exists())


if __name__ == '__main__':
    unittest.main()
