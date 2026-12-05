import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from observe_storage_growth_readonly import observe, ObservationError
from test_analyze_storage_readonly import record


class ObservationTests(unittest.TestCase):
    def test_recent_writer_is_linked_to_its_own_field_sizes_even_when_not_largest(self):
        with tempfile.TemporaryDirectory() as folder:
            db=Path(folder)/'storage.db'
            cold={'estateWebLegacy':{'private-value':'x'*10000}}
            data=b''.join(record(b'set',('aff.profile.v1:cold-private-'+str(i)).encode(),json.dumps(cold).encode()) for i in range(8))
            active=b'aff.profile.v1:active-private'
            old=record(b'set',active,b'{"estate":{"industry":{"machines":{}}},"syncVersion":1}')
            new=record(b'set',active,b'{"estate":{"industry":{"machines":{"1,1":{"type":"miner","buffer":{"private-item":1}}}}},"syncVersion":2}')
            db.write_bytes(data+old)
            def append(_):
                with db.open('ab') as stream: stream.write(new)
            result=observe(db,sleeper=append,clock=iter([0,60,61]).__next__,progress=False,profile_composition=True)
            recent=result['newProfileWritesDetailed']
            self.assertEqual(result['newProfileWriterCount'],1)
            self.assertEqual(recent[0]['setRecords'],1)
            self.assertEqual(recent[0]['recordBytes'],len(new))
            self.assertEqual(recent[0]['latestComposition']['industries'][0]['machineCount'],1)
            self.assertEqual(len(result['latestProfileComposition']['largest']),6)
            self.assertEqual(result['latestProfileComposition']['profileCount'],9)
            self.assertNotIn(recent[0]['keyFingerprint'],[row['keyFingerprint'] for row in result['latestProfileComposition']['largest']])
            for secret in ('cold-private','active-private','private-value','private-item'):
                self.assertNotIn(secret,json.dumps(result))

    def test_only_new_writes_are_counted_and_values_remain_private(self):
        with tempfile.TemporaryDirectory() as folder:
            db = Path(folder) / 'storage.db'
            first = {'id': 'private-person', 'coins': 333111, 'syncVersion': 1,
                     'estate': {'industry': {'lastTick': 1, 'machines': {'1,1': {'buffer': {}}}}}}
            second = json.loads(json.dumps(first))
            second['syncVersion'] = 2
            second['estate']['industry']['lastTick'] = 2
            second['estate']['industry']['machines']['1,1']['buffer'] = {'iron_ore': 2}
            old = record(b'set', b'aff.profile.v1:private-person', json.dumps(first).encode())
            new = record(b'set', b'aff.profile.v1:private-person', json.dumps(second).encode())
            exchange = record(b'set', b'aff.exchange.global.v1', b'private-secret')
            db.write_bytes(old * 100)
            def append(_):
                with db.open('ab') as stream:
                    stream.write(new + new + exchange)
            result = observe(db, sleeper=append, clock=iter([10, 70, 80]).__next__, progress=False)
            self.assertTrue(result['complete'])
            self.assertEqual(result['newAppendedBytes'], len(new) * 2 + len(exchange))
            self.assertEqual(result['countedSetDeleteRecordBytes'], result['newAppendedBytes'])
            self.assertEqual(result['commandsAdded'], {'set': 3})
            self.assertEqual(result['newWriteCategories'][0]['setRecords'], 2)
            changes = result['newProfileWriteAnalysis']
            self.assertEqual(changes['changedProfileRecords'], 1)
            self.assertEqual(changes['unchangedProfileRecords'], 1)
            self.assertEqual(changes['changedFieldRecords']['industry.machines'], 1)
            for secret in ('private-person', 'private-secret', '333111', 'iron_ore'):
                self.assertNotIn(secret, json.dumps(result))
            self.assertEqual(db.read_bytes(), old * 100 + new + new + exchange)
            self.assertEqual([file.name for file in Path(folder).iterdir()], ['storage.db'])

    def test_no_growth_is_not_an_error_and_input_unchanged(self):
        with tempfile.TemporaryDirectory() as folder:
            db = Path(folder) / 'storage.db'
            db.write_bytes(record(b'set', b'aff.registry.v1', b'{}'))
            before = hashlib.sha256(db.read_bytes()).digest()
            result = observe(db, sleeper=lambda _: None, clock=iter([0, 60, 61]).__next__, progress=False)
            self.assertTrue(result['complete'])
            self.assertEqual(result['newAppendedBytes'], 0)
            self.assertEqual(result['newWriteCategories'], [])
            self.assertEqual(before, hashlib.sha256(db.read_bytes()).digest())

    def test_deletes_and_flush_are_visible(self):
        with tempfile.TemporaryDirectory() as folder:
            db = Path(folder) / 'storage.db'
            db.write_bytes(record(b'set', b'aff.room.v1:a', b'{}'))
            def append(_):
                with db.open('ab') as stream:
                    stream.write(record(b'del', b'aff.room.v1:a') + record(b'flushdb'))
            result = observe(db, sleeper=append, clock=iter([0, 60, 61]).__next__, progress=False)
            self.assertEqual(result['commandsAdded'], {'del': 1, 'flushdb': 1})
            self.assertEqual(result['newWriteCategories'][0]['deleteRecords'], 1)
            self.assertGreater(result['newAppendedBytes'], result['countedSetDeleteRecordBytes'])

    def test_partial_baseline_and_partial_new_tail_have_no_window_claims(self):
        with tempfile.TemporaryDirectory() as folder:
            db = Path(folder) / 'storage.db'
            db.write_bytes(b'*3\r\n')
            result = observe(db, sleeper=lambda _: self.fail('Must not start observation'), progress=False)
            self.assertFalse(result['complete'])
            self.assertNotIn('newAppendedBytes', result)
            db.write_bytes(record(b'set', b'k', b'v'))
            def append(_):
                with db.open('ab') as stream:
                    stream.write(b'*3\r\n')
            result = observe(db, sleeper=append, clock=iter([0, 60]).__next__, progress=False)
            self.assertFalse(result['complete'])
            self.assertNotIn('newWriteCategories', result)

    def test_shrink_or_replacement_aborts_without_mutation(self):
        with tempfile.TemporaryDirectory() as folder:
            db = Path(folder) / 'storage.db'
            db.write_bytes(record(b'set', b'k', b'value'))
            def truncate(_):
                db.write_bytes(b'')
            with self.assertRaises(ObservationError):
                observe(db, sleeper=truncate, clock=iter([0, 60]).__next__, progress=False)
            db.write_bytes(record(b'set', b'k', b'value'))
            with patch('observe_storage_growth_readonly.os.path.samestat', return_value=False):
                result = observe(db, sleeper=lambda _: None, progress=False)
                self.assertFalse(result['complete'])

    def test_same_size_in_place_prefix_change_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            db = Path(folder) / 'storage.db'
            db.write_bytes(record(b'set', b'k', b'value'))
            def overwrite(_):
                db.write_bytes(record(b'set', b'k', b'other'))
            with self.assertRaises(ObservationError):
                observe(db, sleeper=overwrite, clock=iter([0, 60]).__next__, progress=False)

    def test_invalid_interval_is_rejected_before_reading(self):
        for seconds in (0, 301):
            with self.assertRaises(ValueError):
                observe('nonexistent.db', seconds=seconds, progress=False)


if __name__ == '__main__':
    unittest.main()
