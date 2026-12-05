"""Offline Windows BuntDB maintenance. No API/network calls or service control.

All historical records must be ordinary SET/DEL/FLUSHDB (no expiration).
Requires Python 3.8+ and the supplied native BuntDB verifier.
"""
import argparse
from contextlib import contextmanager
import ctypes
import gzip
import hashlib
import json
import os
from pathlib import Path
import shutil
import struct
import subprocess
import sys
import tempfile
import time

from analyze_storage_readonly import Reader, ScanError, CHUNK

RESERVE = 128 * CHUNK


class MaintenanceError(Exception):
    pass


def free_guard(directory, needed=0):
    if shutil.disk_usage(directory).free < needed + RESERVE:
        raise MaintenanceError("Insufficient free space; original database is preserved. Free more space and retry.")


def digest_stream(stream):
    digest = hashlib.sha256()
    while True:
        block = stream.read(CHUNK)
        if not block:
            return digest.hexdigest()
        digest.update(block)


def hash_file(path):
    with open(path, "rb") as stream:
        return digest_stream(stream)


def index_records(stream):
    stream.seek(0)
    reader = Reader(stream, os.fstat(stream.fileno()).st_size)
    entries = {}
    while reader.pos < reader.limit:
        start = reader.pos
        count = reader.number(b"*")
        if count not in (1, 2, 3, 5):
            raise MaintenanceError("Unsupported record size; no replacement performed")
        command = reader.bulk()[1].lower()
        if command == b"set" and count == 3:
            key = reader.bulk()[1]
            value_size, digest = reader.bulk(digest_only=True)
            entries[key] = (start, reader.pos - start, value_size, digest)
        elif command == b"set" and count == 5:
            raise MaintenanceError("Expiration records detected; this tool refuses TTL databases")
        elif command == b"del" and count == 2:
            entries.pop(reader.bulk()[1], None)
        elif command == b"flushdb" and count == 1:
            entries.clear()
        else:
            raise MaintenanceError("Unsupported database record; no replacement performed")
    return entries


def fingerprint(entries):
    digest = hashlib.sha256()
    for key in sorted(entries):
        _, _, size, value_hash = entries[key]
        digest.update(struct.pack(">Q", len(key)))
        digest.update(key)
        digest.update(struct.pack(">Q", size))
        digest.update(value_hash)
    return digest.hexdigest()


@contextmanager
def exclusive_file(path, create=False):
    # Deny ALL sharing, including writes and deletion by old cores without .lock support.
    # This is a real Windows handle check, independent of process names/working directory.
    if os.name != "nt":
        raise MaintenanceError("This maintenance entry point requires Windows")
    from ctypes import wintypes
    import msvcrt
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateFileW.argtypes = [wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD,
                                  ctypes.c_void_p, wintypes.DWORD, wintypes.DWORD, wintypes.HANDLE]
    kernel.CreateFileW.restype = wintypes.HANDLE
    access = 0x80000000 | (0x40000000 if create else 0)
    handle = kernel.CreateFileW(str(path), access, 0, None, 4 if create else 3, 0x80, None)
    if handle == ctypes.c_void_p(-1).value:
        raise MaintenanceError("Exclusive open refused (Windows error %d). Stop the core and file readers first." % ctypes.get_last_error())
    try:
        fd = msvcrt.open_osfhandle(handle, os.O_BINARY | (os.O_RDWR if create else os.O_RDONLY))
    except BaseException:
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel.CloseHandle(handle)
        raise
    with os.fdopen(fd, "r+b" if create else "rb", buffering=CHUNK) as stream:
        yield stream


def replace_windows(database, candidate, old_path):
    from ctypes import wintypes
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.ReplaceFileW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.LPCWSTR,
                                   wintypes.DWORD, ctypes.c_void_p, ctypes.c_void_p]
    kernel.ReplaceFileW.restype = wintypes.BOOL
    if old_path.exists():
        raise MaintenanceError("Replacement backup already exists; refusing overwrite")
    if not kernel.ReplaceFileW(str(database), str(candidate), str(old_path), 0, None, None):
        raise MaintenanceError("Atomic replacement failed (Windows error %d); retain ALL maintenance files and do not restart until paths are checked" % ctypes.get_last_error())


def make_backup(source, destination):
    source.seek(0)
    digest = hashlib.sha256()
    with destination.open("xb") as raw:
        with gzip.GzipFile(fileobj=raw, mode="wb", filename="", mtime=0, compresslevel=1) as archive:
            while True:
                block = source.read(CHUNK)
                if not block:
                    break
                free_guard(destination.parent)
                archive.write(block)
                digest.update(block)
        raw.flush()
        os.fsync(raw.fileno())
    with gzip.open(destination, "rb") as restored:
        if digest_stream(restored) != digest.hexdigest():
            raise MaintenanceError("Compressed backup verification failed; original preserved")
    return digest.hexdigest()


def write_candidate(source, entries, destination):
    size = sum(row[1] for row in entries.values())
    free_guard(destination.parent, size)
    with destination.open("xb") as output:
        # Copy verbatim final SET records, including empty values and arbitrary binary bytes.
        for key in sorted(entries):
            offset, length, _, _ = entries[key]
            source.seek(offset)
            while length:
                free_guard(destination.parent)
                block = source.read(min(CHUNK, length))
                if not block:
                    raise MaintenanceError("Source shortened; original preserved")
                output.write(block)
                length -= len(block)
        output.flush()
        os.fsync(output.fileno())
    with destination.open("rb") as stream:
        actual = index_records(stream)
    if len(actual) != len(entries) or fingerprint(actual) != fingerprint(entries):
        raise MaintenanceError("Per-key comparison failed; original preserved")


def verify_native(candidate, expected, verifier):
    if not verifier.is_file():
        raise MaintenanceError("Missing storage-verify.exe; use the complete package")
    result = subprocess.run([str(verifier), str(candidate)], capture_output=True, text=True,
                            timeout=180, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    if result.returncode:
        raise MaintenanceError("Native BuntDB verification failed; original preserved")
    try:
        report = json.loads(result.stdout)
    except ValueError:
        raise MaintenanceError("Native verifier returned invalid output; original preserved")
    if report.get("ok") is not True or report.get("keyCount") != len(expected) or report.get("fingerprint") != fingerprint(expected):
        raise MaintenanceError("Native BuntDB values differ; original preserved")
    return report


def save_report(path, report):
    with path.open("w", encoding="utf-8") as output:
        json.dump(report, output, ensure_ascii=True, indent=2)
        output.flush()
        os.fsync(output.fileno())


def maintain(database, verifier, release_old=False):
    database = database.resolve(strict=True)
    if database.name != "storage.db" or not database.is_file() or database.is_symlink():
        raise MaintenanceError("Expected the exact storage.db regular file")
    verifier = verifier.resolve(strict=True)
    free_guard(database.parent)
    workspace = None
    report = {"ok": False, "databasePath": str(database), "stage": "locking", "oldFileReleased": False}
    try:
        with exclusive_file(Path(str(database) + ".lock"), create=True):
            with exclusive_file(database) as source:
                workspace = Path(tempfile.mkdtemp(prefix="storage-maintenance-", dir=database.parent))
                report_path = workspace / "report.json"
                backup, candidate = workspace / "original.storage.db.gz", workspace / "candidate.db"
                report.update(workspace=str(workspace), backupPath=str(backup), reportPath=str(report_path),
                              originalBytes=os.fstat(source.fileno()).st_size)
                report["stage"] = "parsing"
                print("[StorageMaintenance] parsing original (read only)", flush=True)
                entries = index_records(source)
                report.update(keyCount=len(entries), fingerprint=fingerprint(entries))
                report["stage"] = "backup"
                print("[StorageMaintenance] creating and verifying compressed backup", flush=True)
                report["originalSHA256"] = make_backup(source, backup)
                report["backupBytes"] = backup.stat().st_size
                report["stage"] = "candidate"
                print("[StorageMaintenance] creating candidate and comparing every key", flush=True)
                write_candidate(source, entries, candidate)
                report["nativeVerification"] = verify_native(candidate, entries, verifier)
                report.update(compactedBytes=candidate.stat().st_size, compactedSHA256=hash_file(candidate))
                report["stage"] = "ready-to-replace"
                # Persist recovery metadata BEFORE the first change to the original path.
                save_report(report_path, report)
            # Keep the core's companion lock held through replacement. ReplaceFileW atomically
            # saves the original as old_path; errors never trigger deletion of either file.
            old_path = workspace / "original.uncompressed.db"
            report["oldPath"] = str(old_path)
            print("[StorageMaintenance] replacing offline database", flush=True)
            replace_windows(database, candidate, old_path)
            report["stage"] = "installed"
            save_report(report_path, report)
            with exclusive_file(database) as installed:
                if digest_stream(installed) != report["compactedSHA256"]:
                    raise MaintenanceError("Installed database hash mismatch; retain all backups")
            if release_old:
                with exclusive_file(old_path) as old:
                    if digest_stream(old) != report["originalSHA256"]:
                        raise MaintenanceError("Old database changed; refusing to remove the uncompressed original")
                # Exact file created by ReplaceFileW above, never a directory or computed tree.
                old_path.unlink()
                report["oldFileReleased"] = True
            report.update(ok=True, stage="complete", diskFreeBytes=shutil.disk_usage(database.parent).free)
            save_report(report_path, report)
            return report
    except BaseException as exc:
        report["errorType"] = type(exc).__name__
        if isinstance(exc, (MaintenanceError, ScanError)):
            report["error"] = str(exc)
        else:
            report["error"] = "Operation failed; retain all originals/backups and check the report paths"
        if workspace:
            try:
                save_report(workspace / "report.json", report)
            except OSError:
                pass
        print(json.dumps(report, ensure_ascii=True, indent=2), flush=True)
        raise


def restore_backup(database, report_path):
    database = database.resolve(strict=True)
    report_path = report_path.resolve(strict=True)
    evidence = json.loads(report_path.read_text(encoding="utf-8"))
    backup = report_path.parent / "original.storage.db.gz"
    if (database.name != "storage.db" or
            Path(evidence["databasePath"]).resolve() != database or
            Path(evidence["backupPath"]).resolve() != backup.resolve() or
            report_path.parent.parent.resolve() != database.parent):
        raise MaintenanceError("Restore report does not match this database/workspace")
    size = evidence["originalBytes"]
    if not isinstance(size, int) or size < 0:
        raise MaintenanceError("Invalid original size in report")
    free_guard(database.parent, size)
    candidate = report_path.parent / "restore-candidate.db"
    saved_current = report_path.parent / "before-rollback.db"
    if candidate.exists() or saved_current.exists():
        raise MaintenanceError("Rollback output already exists; retain it and inspect before retrying")
    with exclusive_file(Path(str(database) + ".lock"), create=True):
        with exclusive_file(database):
            digest, count = hashlib.sha256(), 0
            with gzip.open(backup, "rb") as source, candidate.open("xb") as output:
                while True:
                    block = source.read(CHUNK)
                    if not block:
                        break
                    free_guard(database.parent)
                    count += len(block)
                    if count > size:
                        raise MaintenanceError("Backup exceeds the recorded original size; current database preserved")
                    output.write(block)
                    digest.update(block)
                output.flush()
                os.fsync(output.fileno())
            if count != size or digest.hexdigest() != evidence["originalSHA256"]:
                raise MaintenanceError("Backup content does not match original SHA256; current database preserved")
            with candidate.open("rb") as stream:
                entries = index_records(stream)
            if len(entries) != evidence["keyCount"] or fingerprint(entries) != evidence["fingerprint"]:
                raise MaintenanceError("Restored values differ from original manifest; current database preserved")
        replace_windows(database, candidate, saved_current)
        with exclusive_file(database) as installed:
            if digest_stream(installed) != evidence["originalSHA256"]:
                raise MaintenanceError("Rollback installed hash mismatch; retain all files")
    result = {"ok": True, "stage": "rollback-complete", "databasePath": str(database),
              "preservedBeforeRollbackPath": str(saved_current), "originalSHA256": evidence["originalSHA256"]}
    save_report(report_path.parent / "rollback-report.json", result)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("database")
    parser.add_argument("--apply", action="store_true")
    parser.add_argument("--core-stopped", action="store_true")
    parser.add_argument("--release-old-file", action="store_true")
    parser.add_argument("--verifier", default=str(Path(__file__).with_name("storage-verify.exe")))
    parser.add_argument("--restore-report", help="Explicit rollback to the maintenance-time snapshot; preserves the pre-rollback file")
    args = parser.parse_args()
    if not args.apply or not args.core_stopped:
        parser.error("Both --apply and --core-stopped are required; stop the target core and related business services first")
    try:
        if args.restore_report:
            if args.release_old_file:
                raise MaintenanceError("Do not combine rollback with --release-old-file")
            report = restore_backup(Path(args.database), Path(args.restore_report))
        else:
            report = maintain(Path(args.database), Path(args.verifier), args.release_old_file)
    except (MaintenanceError, ScanError, OSError, subprocess.SubprocessError) as exc:
        print("[StorageMaintenance] stopped: " + (str(exc) if isinstance(exc, (MaintenanceError, ScanError)) else type(exc).__name__), file=sys.stderr)
        return 2
    print(json.dumps(report, ensure_ascii=True, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
