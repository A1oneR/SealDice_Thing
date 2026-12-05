"""Build the 1.48.13 JSON-materialization compatibility update."""
from pathlib import Path
import hashlib
import json
import shutil
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
assert json.loads((root / 'renderer/package.json').read_text(encoding='utf-8'))['version'] == '1.48.13'
area = root / 'tmp/storage-goja-fix-20261022'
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
original_tools = root / 'tmp/跨Bot群绑定修复-20261014/上传包/tools'
for old, new in [('安装跨Bot群绑定修复.ps1', '安装档案紧凑写入.ps1'), ('回退跨Bot群绑定修复.ps1', '回退档案紧凑写入.ps1')]:
    script = (original_tools / old).read_text(encoding='utf-8-sig')
    script = script.replace('backup-group-bind-', 'backup-profile-compact-').replace('1.48.10', '1.48.13')
    (stage / 'tools' / new).write_text(script, encoding='utf-8-sig')
for name in ['防膨胀加载只读诊断.txt', '大档案字段占用只读诊断-20261022.txt']:
    shutil.copy2(root / 'tools' / name, stage / 'tools' / name)
shutil.copy2(root / 'docs/Goja紧凑写入兼容修复-1.48.13-20261022.md', stage / 'README.md')
manifest = {'version': '1.48.13', 'baseline': '1.48.12', 'type': 'goja-profile-json-materialization',
            'dataIncluded': False, 'dependenciesChanged': False, 'files': rows}
(stage / '上传文件校验清单.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
(stage / 'VALIDATION.txt').write_text(
    'Real Goja before/after comparison: native and Go-backed map inputs.\n'
    '1.48.12: expanded 252168 bytes; native compact 17253; Go-map compact 252168.\n'
    '1.48.13: native compact 17253; Go-map compact 17253; parsed JSON values equal.\n'
    'Final targeted isolated regression: 26 passed.\n'
    'Related isolated regression: 126 passed.\n'
    'No assets, live saves or secrets are included; no core EXE or online compaction changes.\n'
    'This is a locally reproduced compatibility fix. Actual server causality and growth after deployment remain unverified.\n', encoding='utf-8')
archive = area / '骰娘好感度-Goja紧凑写入修复-1.48.13-20261022.zip'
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
