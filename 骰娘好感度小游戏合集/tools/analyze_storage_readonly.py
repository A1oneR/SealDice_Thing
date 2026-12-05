"""Read BuntDB RESP append logs without opening BuntDB or materializing values.

Python 3.8+, standard library only. Never writes to the database or reports values.
An online scan is a bounded file observation, not a consistent database backup.
"""
import argparse
import collections
import contextlib
import gzip
import hashlib
import json
import os
import shutil
import sys
import time
import zlib


CHUNK = 1024 * 1024
KNOWN = (
    "aff.profile.v1", "aff.registry.v1", "aff.room.v1", "aff.identity",
    "aff.estate.market_state", "aff.estate.rentalForecast", "aff.estate.oracleDossiers",
    "aff.estate.economy", "aff.estate", "aff.exchange.global.v1",
    "aff.exchange.active_traders.v1", "aff.exchange", "aff.logai.receipt",
    "aff.logai", "aff.scratch", "aff.lottery", "aff.videoPoker", "aff.account",
)


def category(key):
    for prefix in KNOWN:
        raw = prefix.encode("ascii")
        if key == raw or (key.startswith(raw) and key[len(raw):len(raw)+1] in (b".", b":")):
            return prefix
    return "other (key names hidden)"


class ScanError(Exception):
    pass


class Reader:
    def __init__(self, stream, limit):
        self.stream, self.limit, self.pos = stream, limit, 0

    def take(self, count):
        if count < 0 or self.pos + count > self.limit:
            raise ScanError("incomplete record at initial file boundary")
        data = self.stream.read(count)
        self.pos += len(data)
        if len(data) != count:
            raise ScanError("file shortened or incomplete read")
        return data

    def number(self, prefix):
        line = self.stream.readline(min(80, self.limit - self.pos))
        self.pos += len(line)
        digits = line[1:-2]
        if not line.startswith(prefix) or not line.endswith(b"\r\n") or not digits.isdigit():
            raise ScanError("invalid RESP header")
        return int(digits)

    def bulk(self, digest_only=False, capture_limit=0):
        self.last_captured = None
        length = self.number(b"$")
        if length + 2 > self.limit - self.pos:
            raise ScanError("incomplete bulk value at initial file boundary")
        if digest_only:
            digest = hashlib.sha256()
            captured = [] if 0 < length <= capture_limit else None
            left = length
            while left:
                part = self.take(min(CHUNK, left))
                digest.update(part)
                if captured is not None:
                    captured.append(part)
                left -= len(part)
            result = digest.digest()
            if captured is not None:
                self.last_captured = b''.join(captured)
        else:
            if length > CHUNK:
                raise ScanError("command/key/option exceeds metadata safety limit")
            result = self.take(length)
        if self.take(2) != b"\r\n":
            raise ScanError("invalid bulk terminator")
        return length, result


def profile_groups(profile):
    estate = profile.get('estate') if isinstance(profile.get('estate'), dict) else {}
    industry = estate.get('industry') if isinstance(estate.get('industry'), dict) else {}
    groups = {
        'profile.metadata': {k: profile.get(k) for k in ('syncVersion', 'updatedAt', '_dirty')},
        'profile.balances': {k: profile.get(k) for k in ('coins', 'affection')},
        'profile.identity': {k: profile.get(k) for k in ('id', 'name', 'registered', 'accountIdentityHistory')},
        'profile.loans': profile.get('loan'), 'profile.exchange': profile.get('exchange'),
        'profile.gameStats': profile.get('stats'), 'profile.holdings': profile.get('estateHoldings'),
        'profile.quota': {k: profile.get(k) for k in ('logaiModelQuotas', 'logaiPromptQuota', 'logaiComicState')},
        'profile.receipts': {k: profile.get(k) for k in ('logaiGenerationTransactions', 'logaiPromptTransactions', 'externalRewardTransactions')},
        'estate.farm': estate.get('farm'), 'estate.ranch': estate.get('ranch'),
        'estate.property': estate.get('estate'),
        'estate.warehouse': {k: estate.get(k) for k in ('warehouse', 'warehouseStoredTime')},
        'industry.clock': industry.get('lastTick'), 'industry.machines': industry.get('machines'),
        'industry.stats': industry.get('stats'), 'industry.displayVeins': industry.get('veins'),
        'industry.other': {k: v for k, v in industry.items() if k not in ('lastTick', 'machines', 'stats', 'veins')},
        'estate.other': {k: v for k, v in estate.items() if k not in ('farm', 'ranch', 'estate', 'warehouse', 'warehouseStoredTime', 'industry')},
    }
    handled = {'estate', 'syncVersion', 'updatedAt', '_dirty', 'coins', 'affection', 'id', 'name', 'registered', 'accountIdentityHistory', 'loan', 'exchange', 'stats', 'estateHoldings', 'logaiModelQuotas', 'logaiPromptQuota', 'logaiComicState', 'logaiGenerationTransactions', 'logaiPromptTransactions', 'externalRewardTransactions'}
    groups['profile.other'] = {k: v for k, v in profile.items() if k not in handled}
    # Retain hashes only. Field names are fixed labels above, never user-supplied.
    return {name: hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=True, separators=(',', ':')).encode('ascii')).digest() for name, value in groups.items()}


def profile_composition_summary(profile, value_bytes):
    """Sizes/counts with fixed labels only; never retain/output actual values."""
    def size(value):
        return len(json.dumps(value, ensure_ascii=False, separators=(',', ':')).encode('utf-8', 'surrogatepass'))

    def fields(value, labels):
        if not isinstance(value, dict):
            return {}
        output = {name: size(value[name]) for name in labels if name in value}
        other = {key: val for key, val in value.items() if key not in labels}
        output['otherFieldsBytes'] = size(other) if other else 0
        output['otherFieldCount'] = len(other)
        return output

    roots = ('estate', 'estateHoldings', 'stats', 'loan', 'exchange', 'bounty', 'demon', 'lottery',
             'logaiGenerationTransactions', 'logaiPromptTransactions', 'externalRewardTransactions',
             'accountIdentityHistory', 'estateWebLegacy', 'webLeisureRooms', 'webAuctionEscrow',
             'lastSignReward', 'slotFreeSpin', 'auctionAssistant')
    estate_labels = ('industry', 'farm', 'ranch', 'estate', 'warehouse', 'warehouseStoredTime', 'rental', 'rentals', 'security',
                     'warehouseLots', 'warehouseCosts', 'warehouseProduced', 'marketBuyLimits', 'lastStealRent',
                     'stealTarget', 'stealTargetHoldingId', 'recentLogs', 'veinSeed')
    industry_labels = ('machines', 'veins', 'veinOverrides', 'blueprints', 'unlockedMap', 'storage', 'stats')
    machine_labels = ('type', 'dir', 'recipe', 'size', 'isPart', 'w', 'h', 'anchor', 'accumSec', 'level',
                      'totalCost', 'burnRemainSec', 'filter', 'filterMode', 'filterTarget', 'sideDir',
                      'horizDir', 'vertDir', 'outPortIdx', 'buffer', 'outBuffer', 'horizBuffer', 'vertBuffer', 'portFilters')
    defaults = {'dir': '>', 'recipe': '', 'size': '1x1', 'isPart': False, 'w': 1, 'h': 1,
                'accumSec': 0, 'level': 1, 'totalCost': 0, 'burnRemainSec': 0, 'filter': '',
                'filterMode': 'filter', 'filterTarget': 'side', 'sideDir': '', 'horizDir': '>',
                'vertDir': 'v', 'outPortIdx': 0, 'buffer': {}, 'outBuffer': {}, 'horizBuffer': {},
                'vertBuffer': {}, 'portFilters': {}}
    estates = [profile.get('estate')]
    if isinstance(profile.get('estateHoldings'), list):
        estates.extend(row.get('estate') for row in profile['estateHoldings'] if isinstance(row, dict))
    industries = []
    for estate in estates:
        if not isinstance(estate, dict) or not isinstance(estate.get('industry'), dict):
            continue
        industry = estate['industry']
        machines = industry.get('machines') if isinstance(industry.get('machines'), dict) else {}
        budget = collections.Counter()
        count, default_count, default_anchors = 0, 0, 0
        for coord, machine in machines.items():
            if not isinstance(machine, dict):
                continue
            count += 1
            for label, amount in fields(machine, machine_labels).items():
                budget[label] += amount
            for label, default in defaults.items():
                if label in machine and type(machine[label]) is type(default) and machine[label] == default:
                    default_count += 1
            default_anchors += int(machine.get('anchor') == coord)
        raw_lots = estate.get('warehouseLots') if isinstance(estate.get('warehouseLots'), dict) else {}
        lot_rows = [lot for rows in raw_lots.values() if isinstance(rows, list) for lot in rows if isinstance(lot, dict)]
        source_counts = collections.Counter(lot.get('source') if lot.get('source') in ('self','market','other','legacy') else 'unknown' for lot in lot_rows)
        rental = estate.get('rental') if isinstance(estate.get('rental'), dict) else {}
        windows = rental.get('windows') if isinstance(rental.get('windows'), dict) else {}
        industries.append({'estateFields': fields(estate, estate_labels),
                           'warehouseBatchSummary': {'itemKinds': len(raw_lots), 'batchRows': len(lot_rows),
                                                     'batchRowsBySource': dict(source_counts)},
                           'rentalWindowRows': {label: len(windows[label]) if isinstance(windows.get(label), list) else 0
                                                for label in ('fridge','rent','climate','rebate')},
                           'industryFields': fields(industry, industry_labels), 'machineCount': count,
                           'rawMachineDefaultFields': default_count, 'rawDefaultAnchors': default_anchors,
                           'machineFieldBytesApprox': dict(budget)})
    stats = profile.get('stats') if isinstance(profile.get('stats'), dict) else {}
    games = ('poker', 'blackjack', 'dmd', 'scratch', 'farkle', 'love', 'tomb', 'bounty', 'fishing', 'fishingCard',
             'auction', 'work', 'expertSudoku', 'demon', 'landlord', 'alchemy', 'fourKnife', 'cthulhudle')
    game_rows = []
    for game in games:
        row = stats.get(game)
        if not isinstance(row, dict):
            continue
        empty = sum(value is None or value is False or value == 0 or value == '' or value == {} or value == []
                    for value in row.values())
        game_rows.append({'game': game, 'bytesApprox': size(row), 'fieldCount': len(row),
                          'zeroOrEmptyFields': empty,
                          'fields': fields(row, ('fishDex', 'biggestFish', 'smallestFish', 'auctionDex',
                                                'auctionVenueStats', 'auctionTopItem', 'bestPokerHand'))})
    game_rows.sort(key=lambda row: row['bytesApprox'], reverse=True)
    return {'valueBytes': value_bytes, 'rootFieldBytesApprox': fields(profile, roots),
            'industries': industries, 'largestGameStats': game_rows[:3]}


def scan(path, progress=True, maintenance_report=None, profile_fields=False, profile_composition=False, composition_limit=6):
    manifest = None
    if maintenance_report:
        with open(maintenance_report, encoding='utf-8-sig') as report:
            manifest = json.load(report)
        sibling = os.path.join(os.path.dirname(os.path.abspath(maintenance_report)), 'original.storage.db.gz')
        path = sibling if os.path.isfile(sibling) else manifest['backupPath']
        if not isinstance(manifest.get('originalBytes'), int) or manifest['originalBytes'] < 0:
            raise ScanError('Invalid originalBytes in maintenance report')
    path = os.path.abspath(path)
    started = time.monotonic()
    live, stats = {}, collections.defaultdict(collections.Counter)
    commands = collections.Counter()
    previous_groups, profile_summary, field_changes = {}, collections.Counter(), collections.Counter()
    compositions = {}
    profile_activity = collections.defaultdict(collections.Counter)
    complete, issue, last_complete, next_progress = True, None, 0, 512 * CHUNK
    with contextlib.ExitStack() as stack:
        raw = stack.enter_context(open(path, 'rb', buffering=CHUNK))
        initial = os.fstat(raw.fileno())
        stream = stack.enter_context(gzip.GzipFile(fileobj=raw, mode='rb')) if manifest else raw
        logical_size = manifest['originalBytes'] if manifest else initial.st_size
        reader = Reader(stream, logical_size)
        try:
            while reader.pos < reader.limit:
                begin = reader.pos
                count = reader.number(b"*")
                if count not in (1, 2, 3, 5):
                    raise ScanError("unsupported RESP array size")
                command = reader.bulk()[1].lower()
                if command == b"set" and count in (3, 5):
                    key = reader.bulk()[1]
                    is_profile = (profile_fields or profile_composition) and key.startswith(b'aff.profile.v1:')
                    value_size, digest = reader.bulk(digest_only=True, capture_limit=2*CHUNK if is_profile else 0)
                    captured = reader.last_captured
                    options = ()
                    if count == 5:
                        mode, expiry = reader.bulk()[1].lower(), reader.bulk()[1]
                        if mode not in (b"ex", b"ae") or not (expiry.isdigit() or (expiry.startswith(b"-") and expiry[1:].isdigit())):
                            raise ScanError("unsupported expiration options")
                        options = (mode, expiry)
                    size = reader.pos - begin
                    if is_profile:
                        compositions.pop(key, None)
                        if profile_composition:
                            profile_activity[key]['setRecords'] += 1
                            profile_activity[key]['recordBytes'] += size
                        profile_summary['setRecords'] += 1
                        if value_size == 0:
                            previous_groups.pop(key, None)
                            profile_summary['emptyValueRecords'] += 1
                        elif captured is None:
                            previous_groups.pop(key, None)
                            profile_summary['recordsOver2MiB'] += 1
                        else:
                            try:
                                profile = json.loads(captured)
                                if not isinstance(profile, dict):
                                    raise ValueError()
                                groups = profile_groups(profile)
                                composition = profile_composition_summary(profile, value_size) if profile_composition else None
                            except (ValueError, UnicodeError, RecursionError):
                                previous_groups.pop(key, None)
                                profile_summary['unreadableProfileRecords'] += 1
                            else:
                                if profile_composition:
                                    compositions[key] = composition
                                previous = previous_groups.get(key)
                                if previous is None:
                                    profile_summary['firstObservedRecords'] += 1
                                else:
                                    changed = [name for name in groups if groups[name] != previous.get(name)]
                                    if not changed:
                                        profile_summary['unchangedProfileRecords'] += 1
                                    else:
                                        profile_summary['changedProfileRecords'] += 1
                                        field_changes.update(changed)
                                        if set(changed) <= {'profile.metadata', 'industry.clock'}:
                                            profile_summary['onlyMetadataOrIndustryClockRecords'] += 1
                                            profile_summary['onlyMetadataOrIndustryClockBytes'] += size
                                previous_groups[key] = groups
                    group = category(key)
                    stat = stats[group]
                    stat["setRecords"] += 1
                    stat["historicalSetBytes"] += size
                    stat["historicalValueBytes"] += value_size
                    previous = live.get(key)
                    if previous and previous[2:] == (digest, options):
                        stat["identicalConsecutiveValueWrites"] += 1
                        stat["identicalConsecutiveValueRecordBytes"] += size
                    live[key] = (size, value_size, digest, options)
                elif command == b"del" and count == 2:
                    key = reader.bulk()[1]
                    live.pop(key, None)
                    previous_groups.pop(key, None)
                    compositions.pop(key, None)
                    stats[category(key)]["deleteRecords"] += 1
                    stats[category(key)]["historicalDeleteBytes"] += reader.pos - begin
                elif command == b"flushdb" and count == 1:
                    live.clear()
                    previous_groups.clear()
                    compositions.clear()
                else:
                    raise ScanError("unsupported BuntDB command")
                commands[command.decode("ascii")] += 1
                last_complete = reader.pos
                if progress and reader.pos >= next_progress:
                    print("Read %.2f / %.2f GiB (read only)" %
                          (reader.pos / 2**30, reader.limit / 2**30), file=sys.stderr, flush=True)
                    next_progress = reader.pos + 512 * CHUNK
            if manifest and stream.read(1):
                raise ScanError('Backup is larger than originalBytes in maintenance report')
        except (ScanError, EOFError, gzip.BadGzipFile, zlib.error) as exc:
            complete, issue = False, str(exc) if isinstance(exc, ScanError) else 'Invalid or incomplete gzip backup'
        final = os.fstat(raw.fileno())
    try:
        current = os.stat(path)
        same_file = os.path.samestat(initial, current)
    except OSError:
        same_file, current = False, final
    if not same_file or final.st_size < initial.st_size or current.st_size < initial.st_size:
        complete, issue = False, "path replaced, removed or file shortened during scan; retry while core is stopped"
    if manifest and (current.st_size != initial.st_size or current.st_mtime_ns != initial.st_mtime_ns):
        complete, issue = False, 'Compressed backup changed during scan'
    for key, (size, value_size, digest, options) in live.items():
        stat = stats[category(key)]
        stat["latestKeys"] += 1
        stat["latestValueBytes"] += value_size
        stat["latestRecordBytesUpperBound"] += size
        stat["latestEmptyValues"] += int(value_size == 0)
        stat["latestKeysWithExpiry"] += int(bool(options))
    live_size = sum(item[0] for item in live.values())
    largest = sorted(live.items(), key=lambda row: row[1][0], reverse=True)[:20]
    disk = shutil.disk_usage(os.path.dirname(path))
    return {
        "databasePath": path, "readOnly": True, "complete": complete, "issue": issue,
        "initialBytes": logical_size, "endBytes": logical_size if manifest else current.st_size,
        "growthDuringScanBytes": 0 if manifest else current.st_size - initial.st_size,
        "sourceFormat": 'gzip-original-backup' if manifest else 'BuntDB-RESP',
        "sourcePhysicalBytes": current.st_size,
        "diskFreeBytes": disk.free, "elapsedSeconds": round(time.monotonic() - started, 2),
        "parsedBytes": last_complete, "unparsedInitialBytes": logical_size - last_complete,
        "commands": dict(commands), "latestKeyCount": len(live),
        "estimatedCompactedBytesUpperBound": live_size if complete else None,
        "estimatedObsoleteRecordBytes": max(0, logical_size - live_size) if complete else None,
        "estimatedObsoletePercent": round(100 * (1 - live_size / logical_size), 2) if complete and logical_size else None,
        "profileWriteAnalysis": dict(profile_summary, changedFieldRecords=dict(field_changes)) if profile_fields else None,
        "latestProfileComposition": {
            'profileCount': len(compositions),
            'totalProfileValueBytes': sum(row['valueBytes'] for row in compositions.values()),
            'largest': [dict(keyFingerprint=hashlib.sha256(key).hexdigest()[:16], **row)
                        for key, row in sorted(compositions.items(), key=lambda item: item[1]['valueBytes'], reverse=True)[:composition_limit or None]],
            'note': 'All latest profile keys, including keys outside the registry. Sizes/counts and fixed labels only. Field sizes are approximate; raw profile valueBytes is exact. Oversized/unreadable profiles are excluded.'
        } if profile_composition else None,
        "profileRecordActivity": {hashlib.sha256(key).hexdigest()[:16]: dict(counts)
                                  for key, counts in profile_activity.items()} if profile_composition else None,
        "categories": [dict(category=name, **stat) for name, stat in sorted(
            stats.items(), key=lambda row: row[1]["historicalSetBytes"], reverse=True)],
        "largestLatestEntries": [{"category": category(key),
            "keyFingerprint": hashlib.sha256(key).hexdigest()[:16],
            "valueBytes": row[1]} for key, row in largest],
        "notes": [
            "No values, raw keys, user IDs or secrets are output. Memory scales with distinct keys, not file size.",
            "Estimates require a complete parse. Latest expiration entries are retained conservatively even when expired.",
            "Online results describe complete records within the initial file length, not a consistent backup or proof of integrity.",
            "Equal-value writes may be intentional (for example renewal of an expiration); counts do not prove a bug.",
            "Profile field counts compare successive observed writes per key; one record can change several groups. Values and identifiers are never output.",
            "Gzip mode reads the original log directly without creating an uncompressed copy; CRC is checked, manifest SHA256 is not independently rechecked.",
            "No database engine, compaction, deletion, lock modification, network request or asset operation is used.",
        ],
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database", nargs='?', help="Exact storage.db path")
    parser.add_argument('--maintenance-report', help='Read original.storage.db.gz beside the offline maintenance report.json')
    parser.add_argument('--profile-fields', action='store_true', help='Count profile field changes, retaining only hashes')
    parser.add_argument('--profile-composition', action='store_true', help='Summarize latest profile field sizes without values or identifiers')
    parser.add_argument("--quiet", action="store_true", help="Do not print progress on stderr")
    args = parser.parse_args()
    try:
        if not args.database and not args.maintenance_report:
            parser.error('Supply database or --maintenance-report')
        report = scan(args.database, progress=not args.quiet, maintenance_report=args.maintenance_report, profile_fields=args.profile_fields, profile_composition=args.profile_composition)
    except (OSError, ValueError, KeyError, ScanError) as exc:
        # Do not print data read from the database even on errors.
        report = {"readOnly": True, "complete": False, "issue": type(exc).__name__,
                  "osErrorCode": getattr(exc, "winerror", None) or getattr(exc, 'errno', None)}
    print(json.dumps(report, ensure_ascii=True, indent=2))
    return 0 if report["complete"] else 2


if __name__ == "__main__":
    sys.exit(main())
