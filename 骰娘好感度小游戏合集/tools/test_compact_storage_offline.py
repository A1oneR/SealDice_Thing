import gzip
import hashlib
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import compact_storage_offline as tool
from analyze_storage_readonly import ScanError


def record(*parts):
    return b'*%d\r\n' % len(parts) + b''.join(b'$%d\r\n' % len(p) + p + b'\r\n' for p in parts)


class OfflineMaintenanceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.verifier = Path(__file__).resolve().parents[1] / 'tmp' / 'storage-size-check-20261019' / 'storage-verify.exe'
        if not cls.verifier.is_file():
            raise RuntimeError('Build the real BuntDB verifier first')

    def test_index_preserves_binary_empty_and_final_values(self):
        import io
        original = record(b'set', b'aff.profile.v1:x', b'old') + record(b'set', b'gone', b'1') + record(b'del', b'gone')
        original += record(b'set', b'aff.profile.v1:x', b'new\r\n\xff\x00') + record(b'set', b'empty', b'')
        with tempfile.TemporaryDirectory() as folder:
            destination = Path(folder) / 'candidate.db'
            source = io.BytesIO(original)
            # index_records intentionally uses a real descriptor, matching production.
            source_path = Path(folder) / 'source.db'
            source_path.write_bytes(original)
            with source_path.open('rb') as source:
                entries = tool.index_records(source)
                self.assertEqual(len(entries), 2)
                tool.write_candidate(source, entries, destination)
            result = tool.verify_native(destination, entries, self.verifier)
            self.assertEqual(result['keyCount'], 2)
            self.assertEqual(source_path.read_bytes(), original)

    def test_flushdb_and_empty_database(self):
        for data in (b'', record(b'set', b'gone', b'1') + record(b'flushdb')):
            with tempfile.TemporaryDirectory() as folder:
                source = Path(folder) / 'storage.db'
                source.write_bytes(data)
                report = tool.maintain(source, self.verifier, release_old=True)
                self.assertTrue(report['ok'])
                self.assertEqual(source.read_bytes(), b'')

    def test_full_replace_release_and_lossless_backup(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'storage.db'
            latest = record(b'set', b'aff.profile.v1:secret-id', b'{"coins":123,"affection":45}')
            original = latest * 8000 + record(b'set', b'empty', b'')
            source.write_bytes(original)
            report = tool.maintain(source, self.verifier, release_old=True)
            self.assertTrue(report['ok'])
            self.assertTrue(report['oldFileReleased'])
            self.assertLess(source.stat().st_size, 200)
            with gzip.open(report['backupPath'], 'rb') as archive:
                self.assertEqual(archive.read(), original)
            self.assertEqual(report['originalSHA256'], hashlib.sha256(original).hexdigest())
            self.assertNotIn('secret-id', str(report))
            self.assertNotIn('coins', str(report))
            self.assertFalse(Path(report['oldPath']).exists())

    def test_default_keeps_uncompressed_original(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'storage.db'
            original = record(b'set', b'a', b'1') * 3
            source.write_bytes(original)
            report = tool.maintain(source, self.verifier)
            self.assertFalse(report['oldFileReleased'])
            self.assertEqual(Path(report['oldPath']).read_bytes(), original)

    def test_explicit_rollback_preserves_new_progress(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'storage.db'
            original = record(b'set', b'a', b'1') * 2
            source.write_bytes(original)
            report = tool.maintain(source, self.verifier, True)
            fresh = source.read_bytes() + record(b'set', b'new-progress', b'kept')
            source.write_bytes(fresh)
            result = tool.restore_backup(source, Path(report['reportPath']))
            self.assertTrue(result['ok'])
            self.assertEqual(source.read_bytes(), original)
            self.assertEqual(Path(result['preservedBeforeRollbackPath']).read_bytes(), fresh)

    def test_corrupt_backup_cannot_replace_current_database(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'storage.db'
            source.write_bytes(record(b'set', b'a', b'1') * 2)
            report = tool.maintain(source, self.verifier, True)
            before = source.read_bytes()
            with gzip.open(report['backupPath'], 'wb') as archive:
                archive.write(b'corrupted')
            with self.assertRaises(tool.MaintenanceError):
                tool.restore_backup(source, Path(report['reportPath']))
            self.assertEqual(source.read_bytes(), before)

    def test_busy_original_is_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'storage.db'
            original = record(b'set', b'a', b'1')
            source.write_bytes(original)
            with source.open('rb'):
                with self.assertRaises(tool.MaintenanceError):
                    tool.maintain(source, self.verifier, True)
            self.assertEqual(source.read_bytes(), original)

    def test_core_companion_lock_is_respected(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'storage.db'
            source.write_bytes(b'')
            with tool.exclusive_file(Path(str(source) + '.lock'), create=True):
                with self.assertRaises(tool.MaintenanceError):
                    tool.maintain(source, self.verifier, True)

    def test_invalid_or_ttl_source_never_replaced(self):
        for data in (b'broken', record(b'set', b'a', b'1')[:-1], record(b'set', b'a', b'1', b'ae', b'1')):
            with tempfile.TemporaryDirectory() as folder:
                source = Path(folder) / 'storage.db'
                source.write_bytes(data)
                with self.assertRaises((tool.MaintenanceError, ScanError)):
                    tool.maintain(source, self.verifier, True)
                self.assertEqual(source.read_bytes(), data)

    def test_native_failure_preserves_original(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'storage.db'
            original = record(b'set', b'a', b'1') * 2
            source.write_bytes(original)
            with patch.object(tool, 'verify_native', side_effect=tool.MaintenanceError('verification failed')):
                with self.assertRaises(tool.MaintenanceError):
                    tool.maintain(source, self.verifier, True)
            self.assertEqual(source.read_bytes(), original)

    def test_backup_write_failure_preserves_original(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'storage.db'
            original = record(b'set', b'a', b'1')
            source.write_bytes(original)
            with patch.object(tool, 'make_backup', side_effect=OSError('disk full')):
                with self.assertRaises(OSError):
                    tool.maintain(source, self.verifier, True)
            self.assertEqual(source.read_bytes(), original)

    def test_low_space_refused_before_backup(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'storage.db'
            source.write_bytes(b'')
            with patch.object(tool.shutil, 'disk_usage', return_value=type('Disk', (), {'free': 1})()):
                with self.assertRaises(tool.MaintenanceError):
                    tool.maintain(source, self.verifier, True)
            self.assertEqual(list(Path(folder).iterdir()), [source])

    def test_replace_failure_preserves_original_and_backup(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'storage.db'
            original = record(b'set', b'a', b'1') * 2
            source.write_bytes(original)
            with patch.object(tool, 'replace_windows', side_effect=tool.MaintenanceError('replace refused')):
                with self.assertRaises(tool.MaintenanceError):
                    tool.maintain(source, self.verifier, True)
            self.assertEqual(source.read_bytes(), original)
            self.assertEqual(len(list(Path(folder).glob('storage-maintenance-*/original.storage.db.gz'))), 1)

    def test_failure_after_replace_keeps_uncompressed_backup(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / 'storage.db'
            original = record(b'set', b'a', b'1') * 2
            source.write_bytes(original)
            real_digest = tool.digest_stream
            calls = [0]
            def digest(stream):
                calls[0] += 1
                return 'invalid' if calls[0] == 2 else real_digest(stream)
            with patch.object(tool, 'digest_stream', digest):
                with self.assertRaises(tool.MaintenanceError):
                    tool.maintain(source, self.verifier, True)
            backups = list(Path(folder).glob('storage-maintenance-*/original.uncompressed.db'))
            self.assertEqual(len(backups), 1)
            self.assertEqual(backups[0].read_bytes(), original)


if __name__ == '__main__':
    unittest.main()
