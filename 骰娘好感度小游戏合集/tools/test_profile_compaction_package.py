"""Exercise the upload ZIP with Windows PowerShell 5.1 against scratch files."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--area', default='tmp/storage-payload-fix-20261021')
parser.add_argument('--version', default='1.48.12')
parser.add_argument('--baseline', default='1.48.11')
args = parser.parse_args()
area = root / args.area
package = json.loads((area / 'package.json').read_text(encoding='utf-8'))
scratch = Path(tempfile.mkdtemp(prefix='package-smoke-', dir=area))
source = scratch / 'unpacked'
with zipfile.ZipFile(package['archive']) as archive:
    for name in archive.namelist():
        assert not Path(name).is_absolute() and '..' not in Path(name).parts
        assert not {'data', '.env', 'node_modules', '.git'}.intersection(Path(name).parts)
    archive.extractall(source)
manifest = json.loads((source / '上传文件校验清单.json').read_text(encoding='utf-8'))
assert manifest['version'] == args.version and manifest['baseline'] == args.baseline
assert len(manifest['files']) == 5
target = scratch / 'existing-project'
initial = {}
for row in manifest['files']:
    rel = row['path']
    baseline = area / 'original' / rel
    original = baseline.read_bytes() if baseline.is_file() else (root / rel).read_bytes()
    dest = target / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(original)
    initial[rel] = original
sentinels = {'data/storage.db': b'database-preserve-exactly\x00\xff',
             '.env': b'TEST_MARKER=preserve-this-fixture\r\n',
             'renderer/data/profiles.json': b'{"test_only":"preserve"}'}
for rel, value in sentinels.items():
    dest = target / rel
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(value)
powershell = Path(os.environ['SystemRoot']) / 'System32/WindowsPowerShell/v1.0/powershell.exe'


def run(script, *args, expect_success=True):
    result = subprocess.run([str(powershell), '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
                             '-File', str(script), *map(str, args)], capture_output=True)
    if (result.returncode == 0) != expect_success:
        raise AssertionError(result.stdout.decode(errors='replace') + result.stderr.decode(errors='replace'))
    return result


def assert_sentinels():
    for rel, value in sentinels.items():
        assert (target / rel).read_bytes() == value, rel


run(source / 'tools/安装档案紧凑写入.ps1', '-TargetRoot', target)
for row in manifest['files']:
    value = (target / row['path']).read_bytes()
    assert len(value) == row['bytes']
    assert hashlib.sha256(value).hexdigest().upper() == row['sha256']
assert_sentinels()
backups = list(target.glob('backup-profile-compact-*'))
assert len(backups) == 1
run(source / 'tools/回退档案紧凑写入.ps1', '-BackupRoot', backups[0])
for rel, value in initial.items():
    assert (target / rel).read_bytes() == value, rel
assert_sentinels()

# An invalid source must fail before replacing any runtime or creating a backup.
damaged = scratch / 'damaged-package'
shutil.copytree(source, damaged)
with (damaged / manifest['files'][0]['path']).open('ab') as stream:
    stream.write(b'\n// invalid hash fixture\n')
run(damaged / 'tools/安装档案紧凑写入.ps1', '-TargetRoot', target, expect_success=False)
assert len(list(target.glob('backup-profile-compact-*'))) == 1
for rel, value in initial.items():
    assert (target / rel).read_bytes() == value
assert_sentinels()
result = {'ok': True, 'shell': str(powershell), 'runtimeFiles': 5,
          'installedHashesMatch': True, 'rollbackBytesMatch': True,
          'dataAndEnvironmentUnchanged': True, 'tamperedPackageRejectedBeforeWrites': True,
          'archiveSha256': hashlib.sha256(Path(package['archive']).read_bytes()).hexdigest().upper()}
(area / 'installation-smoke.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
print(json.dumps(result))
