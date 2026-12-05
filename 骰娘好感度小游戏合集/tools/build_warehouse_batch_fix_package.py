"""Build the verified 1.48.14 industrial warehouse batch update."""
from pathlib import Path
import hashlib
import json
import re
import shutil
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
area = root / 'tmp/warehouse-batch-fix-20261023'
assert json.loads((root / 'renderer/package.json').read_text(encoding='utf-8'))['version'] == '1.48.14'
source = (root / '骰娘好感度小游戏合集2.js').read_text(encoding='utf-8')
assert "warehouseBatchPolicy:'industrial-self-zero-v1'" in source


def counts(name):
    text = (area / name).read_text(encoding='utf-8-sig')
    return text, {key: int(re.findall(r'^ℹ ' + key + r' (\d+)$', text, re.M)[-1])
                  for key in ['tests', 'pass', 'fail', 'cancelled']}


related_text, related = counts('regression-final.log')
baseline_text, baseline = counts('baseline-plugin.log')
_, logai = counts('logai-regression-final.log')
failed = lambda text: set(re.findall(r'^✖ (.+?) \([\d.]+ms\)$', text, re.M))
assert related['fail'] == baseline['fail'] == 6 and failed(related_text) == failed(baseline_text)
assert related['cancelled'] == logai['cancelled'] == 0 and logai['fail'] == 0
goja = json.loads((area / 'goja-warehouse.json').read_text(encoding='utf-8-sig'))
assert goja['ok'] and goja['nativeAndGoMapEqual']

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
    script = script.replace('backup-group-bind-', 'backup-profile-compact-').replace('1.48.10', '1.48.14')
    (stage / 'tools' / new).write_text(script, encoding='utf-8-sig')
for name in ['防膨胀加载只读诊断.txt', 'profile_focus_readonly.py', 'analyze_storage_readonly.py',
             'observe_storage_growth_readonly.py', '核对异常庄园字段-只读.ps1', '压缩后写入与档案核对-只读.ps1']:
    target = stage / 'tools' / name
    if name.endswith('.ps1'):
        target.write_text((root / 'tools' / name).read_text(encoding='utf-8-sig'), encoding='utf-8-sig')
    else:
        shutil.copy2(root / 'tools' / name, target)
shutil.copy2(root / 'docs/工业仓库批次修复-1.48.14-20261023.md', stage / 'README.md')
manifest = {'version': '1.48.14', 'baseline': '1.48.13', 'type': 'industrial-warehouse-batch-compaction',
            'dataIncluded': False, 'dependenciesChanged': False, 'files': rows}
(stage / '上传文件校验清单.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')
validation = (
    'Warehouse before/after economic regression: 7 passed.\n'
    'Synthetic 6843-batch profile: 548327 -> 7813 bytes. Not a live save.\n'
    'Goja native/Go-map probe: '+json.dumps(goja, sort_keys=True)+'\n'
    'Related isolated regression: '+json.dumps(related, sort_keys=True)+'\n'
    'Frozen 1.48.13 plugin.test.js baseline: '+json.dumps(baseline, sort_keys=True)+'\n'
    'All six failures are also reproduced on the unchanged 1.48.13 baseline. They concern old tests reading omitted defaults from raw compact storage.\n'
    'Failing test names: '+json.dumps(sorted(failed(related_text)), ensure_ascii=False)+'\n'
    'Separate LogAI task regression (Python310 with Flask): '+json.dumps(logai, sort_keys=True)+'\n'
    'Initial broad high-concurrency run hit a Python fixture startup timeout and was stopped.\n'
    'A retry with the bundled Python lacked Flask and was stopped; final LogAI results above use the installed Flask runtime.\n'
    'No live saves or secrets used. No EXE, online shrink, schema codec, dependencies or production frequency changed.\n'
    'Deployment, actual field reduction and ongoing server growth require live verification.\n'
)
(stage / 'VALIDATION.txt').write_text(validation, encoding='utf-8')
archive = area / '骰娘好感度-工业仓库批次修复-1.48.14-20261023.zip'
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
