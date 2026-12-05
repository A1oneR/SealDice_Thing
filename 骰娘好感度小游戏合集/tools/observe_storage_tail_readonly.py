"""Read only the next bounded append window; never scan/copy the old database.

Python 3.8+, standard library. No DB engine, locks, output files or network.
An initial EOF is a tentative RESP boundary. Never search forward for another
record after a parse failure: an online boundary can bisect an in-flight write.
"""
import argparse
import collections
import hashlib
import json
import os
import shutil
import sys
import time

from analyze_storage_readonly import Reader, ScanError, category, profile_composition_summary, profile_groups


class TailObservationError(Exception):
    pass


def probe(path, boundary):
    digest = hashlib.sha256()
    with open(path, 'rb') as stream:
        for start in (0, max(0, boundary - 65536)):
            stream.seek(start)
            length = min(65536, boundary - start)
            part = stream.read(length)
            if len(part) != length:
                raise TailObservationError('file shortened')
            digest.update(part)
    return digest.digest()


def observe_tail(path, seconds=60, max_window_bytes=64*1024*1024,
                 sleeper=time.sleep, clock=time.monotonic):
    if not 1 <= seconds <= 300 or not 1024 <= max_window_bytes <= 256*1024*1024:
        raise ValueError('invalid observation bounds')
    path = os.path.abspath(path)
    initial = os.stat(path)
    boundary = initial.st_size
    prefix = probe(path, boundary)
    started = clock()
    # Do not hold a file handle across the observation pause.
    sleeper(seconds)
    elapsed = clock() - started
    current = os.stat(path)
    if elapsed <= 0 or not os.path.samestat(initial, current) or current.st_size < boundary:
        raise TailObservationError('file changed or invalid elapsed time')
    if prefix != probe(path, boundary):
        raise TailObservationError('observed prefix changed')
    end = current.st_size
    limit = min(end, boundary + max_window_bytes)
    stats = collections.defaultdict(collections.Counter)
    commands = collections.Counter()
    writers = {}
    parsed = boundary
    issue = None
    with open(path, 'rb') as stream:
        if not os.path.samestat(initial, os.fstat(stream.fileno())):
            raise TailObservationError('file replaced before reading')
        stream.seek(boundary)
        reader = Reader(stream, limit)
        reader.pos = boundary
        try:
            while reader.pos < limit:
                begin = reader.pos
                count = reader.number(b'*')
                if count not in (1, 2, 3, 5):
                    raise ScanError('unsupported array')
                command = reader.bulk()[1].lower()
                if command == b'set' and count in (3, 5):
                    key = reader.bulk()[1]
                    profile_key = key.startswith(b'aff.profile.v1:')
                    value_size, digest = reader.bulk(digest_only=True, capture_limit=2*1024*1024 if profile_key else 0)
                    captured = reader.last_captured
                    expiry = None
                    if count == 5:
                        mode, value = reader.bulk()[1].lower(), reader.bulk()[1]
                        if mode not in (b'ex', b'ae') or not (value.isdigit() or value.startswith(b'-') and value[1:].isdigit()):
                            raise ScanError('unsupported expiration')
                        expiry = mode, value
                    size = reader.pos - begin
                    if profile_key and len(writers) >= 10000 and hashlib.sha256(key).hexdigest()[:16] not in writers:
                        raise ScanError('writer limit')
                    stat = stats[category(key)]
                    stat['setRecords'] += 1
                    stat['recordBytes'] += size
                    stat['valueBytes'] += value_size
                    if profile_key:
                        fingerprint = hashlib.sha256(key).hexdigest()[:16]
                        row = writers.setdefault(fingerprint, {'setRecords': 0, 'recordBytes': 0,
                            'largestValueBytes': 0, 'identicalWithinWindow': 0,
                            'changedFieldRecordsWithinWindow': collections.Counter()})
                        row['setRecords'] += 1
                        row['recordBytes'] += size
                        row['largestValueBytes'] = max(row['largestValueBytes'], value_size)
                        row['identicalWithinWindow'] += int(row.get('_previousDigest') == (digest, expiry))
                        row['_previousDigest'] = digest, expiry
                        row.pop('lastObservedComposition', None)
                        if value_size == 0:
                            row['lastObservedValueState'] = 'empty'
                            row.pop('_previousGroups', None)
                        elif captured is None:
                            row['lastObservedValueState'] = 'over-2MiB-not-captured'
                            row.pop('_previousGroups', None)
                        else:
                            try:
                                profile = json.loads(captured)
                                if not isinstance(profile, dict):
                                    raise ValueError('not an object')
                                groups = profile_groups(profile)
                                composition = profile_composition_summary(profile, value_size)
                            except (ValueError, UnicodeError, RecursionError):
                                row['lastObservedValueState'] = 'unreadable-profile'
                                row.pop('_previousGroups', None)
                            else:
                                row['lastObservedValueState'] = 'profile'
                                row['lastObservedComposition'] = composition
                                previous = row.get('_previousGroups')
                                if previous is not None:
                                    row['changedFieldRecordsWithinWindow'].update(
                                        name for name, value in groups.items() if value != previous.get(name))
                                row['_previousGroups'] = groups
                elif command == b'del' and count == 2:
                    key = reader.bulk()[1]
                    stats[category(key)]['deleteRecords'] += 1
                    stats[category(key)]['recordBytes'] += reader.pos - begin
                    row = writers.get(hashlib.sha256(key).hexdigest()[:16])
                    if row:
                        row.pop('_previousDigest', None)
                        row.pop('_previousGroups', None)
                        row.pop('lastObservedComposition', None)
                        row['lastObservedValueState'] = 'deleted'
                elif command == b'flushdb' and count == 1:
                    for row in writers.values():
                        row.pop('_previousDigest', None)
                        row.pop('_previousGroups', None)
                        row.pop('lastObservedComposition', None)
                        row['lastObservedValueState'] = 'removed-by-flush'
                else:
                    raise ScanError('unsupported command')
                commands[command.decode('ascii')] += 1
                parsed = reader.pos
        except ScanError:
            # Do not emit raw parser inputs, attempt resync or call this corruption.
            issue = 'window boundary inside a record, unsupported record, or sample limit; retry if needed'
    final = os.stat(path)
    if not os.path.samestat(initial, final) or final.st_size < end or prefix != probe(path, boundary):
        raise TailObservationError('file replaced, shortened or prefix changed during read')
    detailed = []
    for fingerprint, row in sorted(writers.items(), key=lambda item: item[1]['recordBytes'], reverse=True)[:6]:
        detailed.append(dict(keyFingerprint=fingerprint, **{key: value for key, value in row.items() if not key.startswith('_')}))
    return {'readOnly': True, 'mode': 'new-tail-only', 'complete': parsed == end,
            'issue': issue, 'databasePath': path, 'startBytes': boundary, 'endBytes': end,
            'observationSeconds': round(elapsed, 2), 'newAppendedBytes': end-boundary,
            'observedMiBPerHour': round((end-boundary)/elapsed*3600/2**20, 2),
            'parsedRecordBytes': parsed-boundary, 'unparsedWindowBytes': end-parsed,
            'windowReadLimitBytes': max_window_bytes, 'windowLimitReached': end-boundary > max_window_bytes,
            'historicalProbeBytesUpperBound': 6*65536, 'commandsParsed': dict(commands),
            'parsedWriteCategories': [dict(category=name, **counts) for name, counts in sorted(stats.items(), key=lambda item: item[1]['recordBytes'], reverse=True)],
            'profileWriterCountObserved': len(writers), 'profileWritesObserved': detailed,
            'diskFreeBytes': shutil.disk_usage(os.path.dirname(path)).free,
            'notes': ['Only new records after the starting EOF are read; old history is not scanned or copied.',
                      'Three fixed prefix probes detect common replacement/overwrite cases; this is not an integrity proof or consistent backup.',
                      'Initial EOF is a tentative record boundary. No forward resync is attempted after a parse failure.',
                      'Field changes/duplicate counts compare writes within this window only. Last-observed profiles may change again later.',
                      'No values, names, raw keys, user IDs, secrets, database writes, locks, service actions or network requests.',
                      'No writes in a short sample do not prove the issue fixed. The hourly rate is not a daily forecast.']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database')
    parser.add_argument('--seconds', type=int, default=60)
    args = parser.parse_args()
    try:
        result = observe_tail(args.database, seconds=args.seconds)
    except (OSError, ValueError, TailObservationError) as exc:
        result = {'readOnly': True, 'mode': 'new-tail-only', 'complete': False,
                  'issue': type(exc).__name__, 'osErrorCode': getattr(exc, 'winerror', None) or getattr(exc, 'errno', None)}
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0 if result['complete'] else 2


if __name__ == '__main__':
    sys.exit(main())
