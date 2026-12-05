import hashlib
import json
from pathlib import Path
import tempfile
import unittest

from observe_storage_tail_readonly import observe_tail, TailObservationError
from test_analyze_storage_readonly import record


class TailTests(unittest.TestCase):
    def run_window(self, folder, before, added, **kwargs):
        database = Path(folder)/'storage.db'
        database.write_bytes(before)
        def append(_):
            with database.open('ab') as stream:
                stream.write(added)
        result = observe_tail(database, sleeper=append, clock=iter([0,60]).__next__, **kwargs)
        self.assertEqual(database.read_bytes(), before+added)
        self.assertEqual([file.name for file in Path(folder).iterdir()], ['storage.db'])
        return result

    def test_old_history_is_not_parsed_and_only_new_writers_are_output(self):
        with tempfile.TemporaryDirectory() as folder:
            # Deliberately unparsable old prefix: a full scan cannot pass this.
            before = b'old-history-do-not-scan'*50000
            key = b'aff.profile.v1:private-user-name'
            profile = {'name':'hidden-name','coins':123456789,'estate':{'industry':{'machines':{}},
                       'warehouseLots':{'private-item':[{'source':'self','count':2,'cost':0,'storedAt':1,'protected':True}]}}}
            first = record(b'set',key,json.dumps(profile).encode())
            profile['estate']['industry']['lastTick']=2
            second = record(b'set',key,json.dumps(profile).encode())
            other = record(b'set',b'aff.exchange.global.v1',b'private-secret')
            result = self.run_window(folder,before,first+second+second+other)
            self.assertTrue(result['complete'])
            self.assertEqual(result['newAppendedBytes'],len(first)+2*len(second)+len(other))
            self.assertEqual(result['parsedRecordBytes'],result['newAppendedBytes'])
            self.assertEqual(result['commandsParsed'],{'set':4})
            self.assertEqual(result['profileWriterCountObserved'],1)
            row=result['profileWritesObserved'][0]
            self.assertEqual(row['identicalWithinWindow'],1)
            self.assertEqual(row['changedFieldRecordsWithinWindow'],{'industry.clock':1})
            self.assertEqual(row['lastObservedComposition']['industries'][0]['warehouseBatchSummary']['batchRows'],1)
            for secret in ('private-user-name','hidden-name','123456789','private-item','private-secret'):
                self.assertNotIn(secret,json.dumps(result))

    def test_no_growth_does_not_inspect_old_records(self):
        with tempfile.TemporaryDirectory() as folder:
            result=self.run_window(folder,b'old private data',b'')
            self.assertTrue(result['complete'])
            self.assertEqual(result['profileWritesObserved'],[])
            self.assertEqual(result['newAppendedBytes'],0)

    def test_partial_first_record_does_not_resync_to_embedded_fake_record(self):
        with tempfile.TemporaryDirectory() as folder:
            fake=record(b'set',b'aff.profile.v1:must-not-appear',b'{}')
            result=self.run_window(folder,b'*3\r\n$3\r\nset\r\n',b'part of in-flight data'+fake)
            self.assertFalse(result['complete'])
            self.assertEqual(result['parsedRecordBytes'],0)
            self.assertEqual(result['profileWritesObserved'],[])

    def test_partial_end_has_explicit_unparsed_bytes(self):
        with tempfile.TemporaryDirectory() as folder:
            complete=record(b'set',b'aff.exchange.global.v1',b'{}')
            result=self.run_window(folder,b'',complete+b'*3\r\n')
            self.assertFalse(result['complete'])
            self.assertEqual(result['parsedRecordBytes'],len(complete))
            self.assertEqual(result['unparsedWindowBytes'],4)

    def test_set_del_flush_and_expiry_preserve_activity_but_not_stale_profiles(self):
        with tempfile.TemporaryDirectory() as folder:
            key=b'aff.profile.v1:test'
            added=record(b'set',key,b'{}',b'ae',b'1900000000')+record(b'del',key)+record(b'flushdb')
            result=self.run_window(folder,b'',added)
            self.assertTrue(result['complete'])
            row=result['profileWritesObserved'][0]
            self.assertEqual(row['setRecords'],1)
            self.assertNotIn('lastObservedComposition',row)
            self.assertEqual(row['lastObservedValueState'],'removed-by-flush')
            self.assertEqual(result['commandsParsed'],{'set':1,'del':1,'flushdb':1})

    def test_oversized_and_nonobject_values_are_counted_without_echoing_values(self):
        with tempfile.TemporaryDirectory() as folder:
            added=record(b'set',b'aff.profile.v1:large',b'z'*(2*1024*1024+1))+record(b'set',b'aff.profile.v1:bad',b'"private-error-value"')
            result=self.run_window(folder,b'',added)
            self.assertTrue(result['complete'])
            self.assertEqual(result['profileWriterCountObserved'],2)
            self.assertNotIn('private-error-value',json.dumps(result))
            self.assertEqual({r['lastObservedValueState'] for r in result['profileWritesObserved']},{'over-2MiB-not-captured','unreadable-profile'})

    def test_bounded_window_does_not_claim_all_new_bytes_were_parsed(self):
        with tempfile.TemporaryDirectory() as folder:
            result=self.run_window(folder,b'',record(b'set',b'key',b'x'*3000),max_window_bytes=1024)
            self.assertFalse(result['complete'])
            self.assertTrue(result['windowLimitReached'])
            self.assertEqual(result['parsedRecordBytes'],0)

    def test_replaced_shrunk_or_overwritten_files_are_rejected(self):
        for method in ('replace','shrink','overwrite'):
            with self.subTest(method=method),tempfile.TemporaryDirectory() as folder:
                database=Path(folder)/'storage.db';database.write_bytes(b'old-data')
                def change(_):
                    if method=='replace':
                        other=Path(folder)/'replacement';other.write_bytes(b'new-data');other.replace(database)
                    elif method=='shrink':
                        database.write_bytes(b'')
                    else:
                        database.write_bytes(b'new-data')
                with self.assertRaises(TailObservationError):
                    observe_tail(database,sleeper=change,clock=iter([0,60]).__next__)

    def test_invalid_bounds_fail_before_any_read(self):
        for kwargs in ({'seconds':0},{'seconds':301},{'max_window_bytes':1}):
            with self.assertRaises(ValueError):
                observe_tail('missing.db',**kwargs)


if __name__=='__main__':
    unittest.main()
