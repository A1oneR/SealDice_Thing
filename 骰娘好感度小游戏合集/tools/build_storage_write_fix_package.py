"""Build the matched JS/renderer update without data, secrets or dependencies."""
from pathlib import Path
import hashlib
import json
import shutil
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
area = root / 'tmp' / 'storage-write-fix-20261019'
area.mkdir(parents=True, exist_ok=True)
stage = Path(tempfile.mkdtemp(prefix='upload-', dir=area))
runtime = ['骰娘好感度小游戏合集2.js', 'renderer/server.js', 'renderer/estate_source_engine.js',
           'renderer/package.json', 'renderer/package-lock.json']
rows = []
for rel in runtime:
    source = root / rel
    target = stage / rel
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, target)
    rows.append({'path': rel, 'bytes': target.stat().st_size,
                 'sha256': hashlib.sha256(target.read_bytes()).hexdigest().upper()})
(stage / 'tools').mkdir()
old_tools = root / 'tmp' / '跨Bot群绑定修复-20261014' / '上传包' / 'tools'
for old, new in [('安装跨Bot群绑定修复.ps1', '安装存档写入优化.ps1'), ('回退跨Bot群绑定修复.ps1', '回退存档写入优化.ps1')]:
    text = (old_tools / old).read_text(encoding='utf-8-sig')
    text = text.replace('backup-group-bind-', 'backup-storage-write-').replace('1.48.10', '1.48.11')
    if old.startswith('回退'):
        text = text.replace("$ErrorActionPreference='Stop'", "$ErrorActionPreference='Stop'\nWrite-Warning '整体回退前，先在新版本完成或恢复 lean-v1 待处理事务；旧版本不理解新协议。'")
    (stage / 'tools' / new).write_text(text, encoding='utf-8-sig')
for name in ['检查存档空间预警.ps1', '防膨胀加载只读诊断.txt']:
    target = stage / 'tools' / name
    text = (root / 'tools' / name).read_text(encoding='utf-8-sig')
    target.write_text(text, encoding='utf-8-sig' if name.endswith('.ps1') else 'utf-8')
shutil.copy2(root / 'docs' / '存档写入防膨胀-1.48.11-20261019.md', stage / 'README.md')
manifest = {'version': '1.48.11', 'baseline': '1.48.10', 'type': 'storage-write-reduction',
            'dataIncluded': False, 'dependenciesChanged': False, 'files': rows}
(stage / '上传文件校验清单.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
(stage / 'VALIDATION.txt').write_text(
    'Local isolated related regression: 120 passed.\n'
    'Final targeted regression after scope refinement: 48 passed.\n'
    '100 unchanged saves and 100 identical shared-world syncs: zero appended writes.\n'
    'Large-world HTTP fixture: full world snapshot 2285161 bytes; durable lean entry 772 bytes.\n'
    'Deployment and actual server growth rate are not verified.\n', encoding='utf-8')
archive = area / '骰娘好感度-存档写入优化-1.48.11-20261019.zip'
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
