"""Compare two bounded BuntDB log scans to isolate newly appended writes.

Python 3.8+, standard library only. Read-only; no DB engine, file copy or output
file is used. The existing analyzer supplies the parser and privacy boundaries.
"""
import argparse
import hashlib
import json
import os
import sys
import time

from analyze_storage_readonly import scan


class ObservationError(Exception):
    pass


COUNTERS = ('setRecords', 'historicalSetBytes', 'historicalValueBytes',
            'identicalConsecutiveValueWrites', 'identicalConsecutiveValueRecordBytes',
            'deleteRecords', 'historicalDeleteBytes')


def prefix_probe(path, length):
    """Check first/last 64KiB of the observed prefix, never emit their content."""
    digest = hashlib.sha256()
    with open(path, 'rb') as stream:
        for start in (0, max(0, length - 65536)):
            stream.seek(start)
            count = min(65536, length - start)
            block = stream.read(count)
            if len(block) != count:
                raise ObservationError('file shortened during prefix check')
            digest.update(block)
    return digest.digest()


def differences(before, after):
    keys = set(before) | set(after)
    out = {}
    for key in keys:
        a, b = before.get(key, 0), after.get(key, 0)
        if not isinstance(a, int) or not isinstance(b, int) or b < a:
            raise ObservationError('historical counters regressed; observation invalid')
        if b != a:
            out[key] = b - a
    return out


def observe(path, seconds=60, sleeper=time.sleep, clock=time.monotonic, progress=True, profile_composition=False):
    if not 1 <= seconds <= 300:
        raise ValueError('seconds must be between 1 and 300')
    path = os.path.abspath(path)
    identity = os.stat(path)
    started = clock()
    before = scan(path, progress=progress, profile_fields=True, profile_composition=profile_composition, composition_limit=0)
    if not before['complete']:
        if profile_composition:
            before['latestProfileComposition']['largest'] = before['latestProfileComposition']['largest'][:6]
        return {'readOnly': True, 'complete': False, 'stage': 'baseline-scan',
                'issue': before['issue'], 'baseline': before,
                'note': 'No observation estimate is available. A partial online tail is not proof of corruption.'}
    boundary = before['initialBytes']
    baseline_probe = prefix_probe(path, boundary)
    if progress:
        print('Baseline complete. Observing ordinary writes for %s seconds; do not compact or restart during this check.' % seconds,
              file=sys.stderr, flush=True)
    sleeper(seconds)
    observed_at = clock()
    mid = os.stat(path)
    if not os.path.samestat(identity, mid) or mid.st_size < boundary:
        raise ObservationError('file replaced, removed or shortened; no growth estimate')
    after = scan(path, progress=progress, profile_fields=True, profile_composition=profile_composition, composition_limit=0)
    final = os.stat(path)
    if not os.path.samestat(identity, final) or final.st_size < after['initialBytes']:
        raise ObservationError('file replaced or shortened during observation')
    if prefix_probe(path, boundary) != baseline_probe:
        raise ObservationError('observed prefix changed; this was not append-only growth')
    if not after['complete']:
        if profile_composition:
            after['latestProfileComposition']['largest'] = after['latestProfileComposition']['largest'][:6]
        return {'readOnly': True, 'complete': False, 'stage': 'final-scan',
                'issue': after['issue'], 'current': after,
                'note': 'No window counters are reported from a partial scan. A partial online tail is not proof of corruption.'}
    # The first/second initial-length boundaries include baseline scan duration
    # plus the pause. Writes after the second boundary remain outside the sample.
    elapsed = observed_at - started
    if elapsed <= 0 or after['initialBytes'] < boundary:
        raise ObservationError('invalid time or file-size boundary')
    categories_before = {row['category']: row for row in before['categories']}
    categories_after = {row['category']: row for row in after['categories']}
    categories = []
    for label in sorted(set(categories_before) | set(categories_after)):
        old, new = categories_before.get(label, {}), categories_after.get(label, {})
        diff = differences({key: old.get(key, 0) for key in COUNTERS},
                           {key: new.get(key, 0) for key in COUNTERS})
        if diff:
            categories.append(dict(category=label, **diff))
    categories.sort(key=lambda row: row.get('historicalSetBytes', 0) + row.get('historicalDeleteBytes', 0), reverse=True)
    old_profile = dict(before['profileWriteAnalysis'])
    new_profile = dict(after['profileWriteAnalysis'])
    old_fields = old_profile.pop('changedFieldRecords')
    new_fields = new_profile.pop('changedFieldRecords')
    profile_changes = differences(old_profile, new_profile)
    profile_changes['changedFieldRecords'] = differences(old_fields, new_fields)
    appended = after['initialBytes'] - boundary
    counted_bytes = sum(row.get('historicalSetBytes', 0) + row.get('historicalDeleteBytes', 0) for row in categories)
    detailed = []
    if profile_composition:
        old_activity, new_activity = before['profileRecordActivity'], after['profileRecordActivity']
        current = {row['keyFingerprint']: row for row in after['latestProfileComposition']['largest']}
        for fingerprint, counters in new_activity.items():
            diff = differences(old_activity.get(fingerprint, {}), counters)
            if diff:
                detailed.append(dict(keyFingerprint=fingerprint, **diff, latestComposition=current.get(fingerprint)))
        detailed.sort(key=lambda row: row.get('recordBytes', 0), reverse=True)
        # The scanner exposes all current summaries to this local computation,
        # but the public report keeps only the six largest current/new writers.
        after['latestProfileComposition']['largest'] = after['latestProfileComposition']['largest'][:6]
    return {
        'readOnly': True, 'complete': True, 'databasePath': path,
        'requestedPauseSeconds': seconds, 'observedBoundarySecondsApprox': round(elapsed, 2),
        'startBytes': boundary, 'endBytes': after['initialBytes'],
        'newAppendedBytes': appended, 'newMiB': round(appended / 2**20, 3),
        'observedMiBPerHour': round(appended / elapsed * 3600 / 2**20, 2),
        'countedSetDeleteRecordBytes': counted_bytes,
        'commandsAdded': differences(before['commands'], after['commands']),
        'newWriteCategories': categories, 'newProfileWriteAnalysis': profile_changes,
        'currentProfileCategory': next((row for row in after['categories'] if row['category'] == 'aff.profile.v1'), None),
        'newProfileWritesDetailed': detailed[:6] if profile_composition else None,
        'newProfileWriterCount': len(detailed) if profile_composition else None,
        'latestProfileComposition': after['latestProfileComposition'] if profile_composition else None,
        'currentEffectiveRecordBytesUpperBound': after['estimatedCompactedBytesUpperBound'],
        'currentObsoletePercent': after['estimatedObsoletePercent'],
        'currentDiskFreeBytes': after['diskFreeBytes'],
        'baselineScanSeconds': before['elapsedSeconds'], 'finalScanSeconds': after['elapsedSeconds'],
        'scanDurationSeconds': round(clock() - started, 2),
        'notes': [
            'Counters describe only appended complete records between the two initial-length boundaries, not the entire historical log.',
            'The interval includes the first scan plus the pause; rates are a short observation, not a daily-growth forecast.',
            'No writes during a short sample do not prove the original growth is fixed. Repeat during ordinary activity if needed.',
            'No values, raw keys, user IDs, secrets, DB copies, lock changes, messages, generation calls or asset operations are used.',
            'Online observations are not a consistent backup or an integrity proof. Keep existing recovery records and backups.',
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database')
    parser.add_argument('--seconds', type=int, default=60)
    parser.add_argument('--quiet', action='store_true')
    parser.add_argument('--profile-composition', action='store_true')
    args = parser.parse_args()
    try:
        result = observe(args.database, seconds=args.seconds, progress=not args.quiet, profile_composition=args.profile_composition)
    except (OSError, ValueError, ObservationError) as exc:
        # Never echo exception arguments containing keys or JSON values.
        result = {'readOnly': True, 'complete': False, 'issue': type(exc).__name__,
                  'osErrorCode': getattr(exc, 'winerror', None) or getattr(exc, 'errno', None)}
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0 if result['complete'] else 2


if __name__ == '__main__':
    sys.exit(main())
