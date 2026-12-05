import contextlib
import hashlib
import gzip
import json
import io
import os
from pathlib import Path
import tempfile
import tracemalloc
import unittest
from unittest.mock import patch

from analyze_storage_readonly import scan, Reader


def record(*parts):
    return b'*%d\r\n' % len(parts) + b''.join(
        b'$%d\r\n' % len(p) + p + b'\r\n' for p in parts)


class StorageAnalysisTest(unittest.TestCase):
    def check_scan(self, data):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'storage.db'
            path.write_bytes(data)
            before = hashlib.sha256(data).digest()
            result = scan(path, progress=False)
            self.assertEqual(hashlib.sha256(path.read_bytes()).digest(), before)
            self.assertEqual([p.name for p in Path(folder).iterdir()], ['storage.db'])
            return result

    def test_latest_data_and_history_are_distinct(self):
        old = record(b'set', b'aff.profile.v1:private-id', b'{"coins":10}')
        new = record(b'set', b'aff.profile.v1:private-id', b'{"coins":11}')
        dead = record(b'set', b'deleted', b'temporary')
        result = self.check_scan(old + old + new + dead + record(b'del', b'deleted'))
        self.assertTrue(result['complete'])
        self.assertEqual(result['latestKeyCount'], 1)
        self.assertEqual(result['estimatedCompactedBytesUpperBound'], len(new))
        self.assertEqual(result['categories'][0]['identicalConsecutiveValueWrites'], 1)
        self.assertNotIn('private-id', str(result))
        self.assertNotIn('coins', str(result))

    def test_binary_values_and_empty_values(self):
        raw = record(b'set', b'aff.estate.webSecret.v1', b'secret\x00\r\n$-1\xff')
        result = self.check_scan(raw + record(b'set', b'empty', b''))
        self.assertEqual(result['latestKeyCount'], 2)
        self.assertEqual(result['estimatedObsoleteRecordBytes'], 0)
        self.assertNotIn('webSecret', str(result))
        self.assertNotIn('secret', str(result['largestLatestEntries']))

    def test_flush_and_expiration_conservative_upper_bound(self):
        live = record(b'set', b'aff.profile.v1:a', b'{}', b'ae', b'1')
        result = self.check_scan(record(b'set', b'dead', b'1') + record(b'flushdb') + live)
        self.assertEqual(result['estimatedCompactedBytesUpperBound'], len(live))
        self.assertEqual(result['categories'][0]['latestKeysWithExpiry'], 1)

    def test_partial_tail_never_reports_recoverable_space(self):
        result = self.check_scan(record(b'set', b'ok', b'1') + b'*3\r\n$3\r\nset\r\n$1\r\nk\r\n$99\r\nabc')
        self.assertFalse(result['complete'])
        self.assertIsNone(result['estimatedObsoleteRecordBytes'])
        self.assertEqual(result['latestKeyCount'], 1)

    def test_unknown_command_and_corrupt_data_are_not_skipped(self):
        for data in (record(b'get', b'key'), b'SQLite format 3\x00', b'*3\r\n$-1\r\n',
                     record(b'set', b'key', b'value')[:-2] + b'xx'):
            self.assertFalse(self.check_scan(data)['complete'])

    def test_empty_file(self):
        result = self.check_scan(b'')
        self.assertTrue(result['complete'])
        self.assertEqual(result['estimatedCompactedBytesUpperBound'], 0)

    def test_growth_is_bounded_to_initial_length(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'storage.db'
            first, second = record(b'set', b'a', b'1'), record(b'set', b'b', b'2')
            path.write_bytes(first)
            original = Reader.bulk
            def append_once(reader, *args, **kwargs):
                if path.stat().st_size == len(first):
                    with path.open('ab') as output:
                        output.write(second)
                return original(reader, *args, **kwargs)
            with patch.object(Reader, 'bulk', append_once):
                result = scan(path, progress=False)
            self.assertTrue(result['complete'])
            self.assertEqual(result['latestKeyCount'], 1)
            self.assertEqual(result['growthDuringScanBytes'], len(second))

    def test_replacement_invalidates_estimate(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'storage.db'
            path.write_bytes(record(b'set', b'a', b'1'))
            with patch('analyze_storage_readonly.os.path.samestat', return_value=False):
                result = scan(path, progress=False)
            self.assertFalse(result['complete'])
            self.assertIsNone(result['estimatedCompactedBytesUpperBound'])

    def test_large_value_is_streamed(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'storage.db'
            size = 40 * 1024 * 1024
            with path.open('wb') as output:
                output.write(b'*3\r\n$3\r\nset\r\n$1\r\nk\r\n$%d\r\n' % size)
                for _ in range(40):
                    output.write(b'x' * 1024 * 1024)
                output.write(b'\r\n')
            tracemalloc.start()
            try:
                result = scan(path, progress=False)
                _, peak = tracemalloc.get_traced_memory()
            finally:
                tracemalloc.stop()
            self.assertTrue(result['complete'])
            self.assertEqual(result['largestLatestEntries'][0]['valueBytes'], size)
            self.assertLess(peak, 12 * 1024 * 1024)

    def test_gzip_maintenance_backup_is_scanned_without_extracting(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            old = record(b'set', b'aff.profile.v1:private-user', b'{"coins":1}')
            latest = record(b'set', b'aff.profile.v1:private-user', b'{"coins":2}')
            data = old * 50 + latest
            backup = root / 'original.storage.db.gz'
            with gzip.open(backup, 'wb') as output:
                output.write(data)
            report = root / 'report.json'
            report.write_text(json.dumps({'originalBytes':len(data),'backupPath':'moved-backup-path'}))
            before = {p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in root.iterdir()}
            result = scan(None, progress=False, maintenance_report=report, profile_fields=True)
            self.assertTrue(result['complete'])
            self.assertEqual(result['initialBytes'], len(data))
            self.assertEqual(result['estimatedCompactedBytesUpperBound'], len(latest))
            self.assertEqual(result['sourceFormat'], 'gzip-original-backup')
            self.assertEqual(result['profileWriteAnalysis']['changedFieldRecords']['profile.balances'],1)
            self.assertNotIn('private-user', str(result))
            self.assertEqual(before,{p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in root.iterdir()})

    def test_gzip_size_mismatch_and_bad_crc_do_not_report_reclaimable_space(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder);data=record(b'set',b'a',b'1')
            backup=root/'original.storage.db.gz';report=root/'report.json'
            for size in (len(data)-1,len(data)+1):
                with gzip.open(backup,'wb') as output: output.write(data)
                report.write_text(json.dumps({'originalBytes':size,'backupPath':str(backup)}))
                result=scan(None,progress=False,maintenance_report=report)
                self.assertFalse(result['complete']);self.assertIsNone(result['estimatedObsoleteRecordBytes'])
            with gzip.open(backup,'wb') as output: output.write(data)
            damaged=bytearray(backup.read_bytes());damaged[-8]^=1;backup.write_bytes(damaged)
            report.write_text(json.dumps({'originalBytes':len(data),'backupPath':str(backup)}))
            self.assertFalse(scan(None,progress=False,maintenance_report=report)['complete'])

    def test_profile_changes_distinguish_metadata_clock_and_balances(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'storage.db'
            first={'id':'private-user','name':'private-name','coins':987654321,'syncVersion':1,'estate':{'industry':{'lastTick':1}}}
            second=json.loads(json.dumps(first));second['syncVersion']=2;second['estate']['industry']['lastTick']=2
            third=json.loads(json.dumps(second));third['coins']+=1
            path.write_bytes(b''.join(record(b'set',b'aff.profile.v1:private-user',json.dumps(p).encode()) for p in [first,second,third,third]))
            result=scan(path,progress=False,profile_fields=True);summary=result['profileWriteAnalysis']
            self.assertEqual(summary['onlyMetadataOrIndustryClockRecords'],1)
            self.assertEqual(summary['unchangedProfileRecords'],1)
            self.assertEqual(summary['changedFieldRecords']['profile.balances'],1)
            self.assertEqual(summary['changedFieldRecords']['industry.clock'],1)
            for secret in ('private-user','private-name','987654321'):
                self.assertNotIn(secret,str(result))

    def test_latest_composition_includes_unregistered_keys_and_hides_values(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'storage.db'
            profile = {'id':'private-id','name':'private-name','coins':1987654321,
                       'unknown-private-field':{'private-value': 'secret-payload'},
                       'estate':{'industry':{'machines':{'1,1':{'type':'conveyor','dir':'>','level':1,'buffer':{}}},
                                             'veins':{'1,1':None}}},
                       'stats':{'fishing':{'plays':0,'fishDex':{'private-fish':{'count':1}}}}}
            raw = json.dumps(profile).encode()
            path.write_bytes(record(b'set',b'aff.profile.v1:unregistered-private-id',raw))
            before = path.read_bytes()
            result = scan(path, progress=False, profile_composition=True)
            summary = result['latestProfileComposition']
            self.assertEqual(summary['profileCount'],1)
            self.assertEqual(summary['totalProfileValueBytes'],len(raw))
            industry = summary['largest'][0]['industries'][0]
            self.assertEqual(industry['machineCount'],1)
            self.assertEqual(industry['rawMachineDefaultFields'],3)
            self.assertIn('veins',industry['industryFields'])
            self.assertEqual(summary['largest'][0]['largestGameStats'][0]['game'],'fishing')
            for secret in ('private-id','private-name','1987654321','private-fish','secret-payload','unknown-private-field'):
                self.assertNotIn(secret,json.dumps(result))
            self.assertEqual(before,path.read_bytes())

    def test_composition_tracks_latest_values_and_removes_deleted_or_invalid_records(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'storage.db'
            key = b'aff.profile.v1:a'
            for tail in (record(b'del',key),record(b'flushdb'),record(b'set',key,b''),record(b'set',key,b'null'),
                         record(b'set',key,b'x'*(2*1024*1024+1))):
                path.write_bytes(record(b'set',key,b'{"estate":{"industry":{}}}')+tail)
                result=scan(path,progress=False,profile_composition=True)
                self.assertEqual(result['latestProfileComposition']['profileCount'],0)
            path.write_bytes(record(b'set',key,b'{"stats":{"work":{"plays":0}}}')+record(b'set',key,b'{"stats":{"work":{"plays":1}}}'))
            result=scan(path,progress=False,profile_composition=True)
            self.assertEqual(result['latestProfileComposition']['profileCount'],1)
            self.assertEqual(next(iter(result['profileRecordActivity'].values()))['setRecords'],2)

    def test_composition_handles_json_escaped_unpaired_surrogates(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'storage.db'
            path.write_bytes(record(b'set',b'aff.profile.v1:a',b'{"name":"\\ud800","estate":{}}'))
            self.assertTrue(scan(path,progress=False,profile_composition=True)['complete'])


if __name__ == '__main__':
    unittest.main()
