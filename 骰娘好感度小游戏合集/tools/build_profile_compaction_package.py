"""Build the 1.48.12 payload update; never include live data or credentials."""
from pathlib import Path
import hashlib
import json
import shutil
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
area = root / 'tmp' / 'storage-payload-fix-20261021'
area.mkdir(parents=True, exist_ok=True)
stage = Path(tempfile.mkdtemp(prefix='upload-', dir=area))
runtime = ['骰娘好感度小游戏合集2.js', 'renderer/server.js', 'renderer/estate_source_engine.js',
           'renderer/package.json', 'renderer/package-lock.json']
rows = []
for rel in runtime:
    target = stage / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(root / rel, target)
    rows.append({'path': rel, 'bytes': target.stat().st_size,
                 'sha256': hashlib.sha256(target.read_bytes()).hexdigest().upper()})
(stage / 'tools').mkdir()
original_tools = root / 'tmp' / '跨Bot群绑定修复-20261014' / '上传包' / 'tools'
for old, new in [('安装跨Bot群绑定修复.ps1', '安装档案紧凑写入.ps1'), ('回退跨Bot群绑定修复.ps1', '回退档案紧凑写入.ps1')]:
    script = (original_tools / old).read_text(encoding='utf-8-sig')
    script = script.replace('backup-group-bind-', 'backup-profile-compact-').replace('1.48.10', '1.48.12')
    (stage / 'tools' / new).write_text(script, encoding='utf-8-sig')
for name in ['检查存档空间预警.ps1', '防膨胀加载只读诊断.txt']:
    (stage / 'tools' / name).write_text((root / 'tools' / name).read_text(encoding='utf-8-sig'),
                                     encoding='utf-8-sig' if name.endswith('.ps1') else 'utf-8')
shutil.copy2(root / 'docs' / '档案紧凑写入-1.48.12-20261021.md', stage / 'README.md')
manifest = {'version': '1.48.12', 'baseline': '1.48.11', 'type': 'profile-json-compaction',
            'dataIncluded': False, 'dependenciesChanged': False, 'files': rows}
(stage / '上传文件校验清单.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
(stage / 'VALIDATION.txt').write_text(
    'Local isolated related regression: 124 passed.\n'
    'Final targeted regression: 8 passed.\n'
    '601 machines: full JSON 307713 bytes; compact JSON 63768 bytes (79% reduction).\n'
    '21 production checkpoints: full JSON 1212399 bytes; compact JSON 187702 bytes (85% reduction).\n'
    'Includes 30-second checkpoints, 36-hour offline restart, frozen 1.48.11 reader functions,\n'
    'quota/migration interruption recovery, and query-only write budgets.\n'
    'No live deployment or actual server growth rate has been verified.\n'
    'This does not enable online BuntDB compaction or replace the core EXE.\n', encoding='utf-8')
archive = area / '骰娘好感度-档案紧凑写入-1.48.12-20261021.zip'
with zipfile.ZipFile(archive, 'w', zipfile.ZIP_DEFLATED) as output:
    for file in sorted(stage.rglob('*')):
        if file.is_file():
            output.write(file, file.relative_to(stage).as_posix())
with zipfile.ZipFile(archive) as check:
    assert check.testzip() is None
result = {'archive': str(archive), 'staging': str(stage), 'runtimeFiles': len(rows),
          'bytes': archive.stat().st_size, 'sha256': hashlib.sha256(archive.read_bytes()).hexdigest().upper()}
(area / 'package.json').write_text(json.dumps(result, ensure_ascii=True, indent=2), encoding='utf-8')
print(json.dumps(result, ensure_ascii=True))
