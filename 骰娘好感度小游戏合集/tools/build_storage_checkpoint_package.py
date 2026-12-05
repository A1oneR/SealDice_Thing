"""Bundle the paired plugin and independently named AirSP core, without saves."""
from pathlib import Path
import hashlib
import json
import re
import shutil
import tempfile
import zipfile

root=Path(__file__).resolve().parents[1]
area=root/'tmp/storage-checkpoint-fix-20261025'
core=root.parent/'sealdice-core-master_AirSP'
assert json.loads((root/'renderer/package.json').read_text(encoding='utf-8'))['version']=='1.48.15'


def node_result(name):
    text=(area/name).read_text(encoding='utf-8-sig')
    result={key:int(re.findall(r'^ℹ '+key+r' (\d+)$',text,re.M)[-1]) for key in ['tests','pass','fail','cancelled']}
    assert result['fail']==result['cancelled']==0,result
    return result


def go_result(name,expected_failures=()):
    rows=[json.loads(line) for line in (area/name).read_text(encoding='utf-8-sig').splitlines() if line.strip()]
    failed=[row['Test'] for row in rows if row.get('Action')=='fail' and row.get('Test')]
    assert failed==list(expected_failures),(name,failed)
    package=[row for row in rows if row.get('Action') in ('pass','fail') and not row.get('Test')][-1]
    assert package['Action']==('fail' if expected_failures else 'pass')
    return {'passedIncludingSubtests':sum(row.get('Action')=='pass' and bool(row.get('Test')) for row in rows),'failed':failed,'packageResult':package['Action']}


build=json.loads((area/'core-build.json').read_text(encoding='utf-8'))
probe=json.loads((area/'goja-checkpoint.json').read_text(encoding='utf-8-sig'))
assert build['ok'] and probe['ok'] and probe['nativeAndGoMapEqual']
binary=area/'sealdice-core-v1613-AirSP-storagegc-20261025.exe'
assert hashlib.sha256(binary.read_bytes()).hexdigest().upper()==build['sha256']
validation={'syntheticOnly':True,'productionDeploymentVerified':False,
    'relatedPluginRegression':node_result('plugin-regression.log'),
    'finalWarehouseNegativeControl':node_result('checkpoint-final.log'),
    'httpHealthAndLogaiRegression':node_result('http-logai-final.log'),
    'gojaProfileCheckpoint':probe,'coreBuild':build,
    'airspStorageLifecycle':go_result('core-storage-tests.jsonl'),
    'buntdbTargetedFinal':go_result('buntdb-targeted-final.jsonl'),
    'buntdbFull':go_result('buntdb-tests.jsonl',['TestVariousTx']),
    'untouchedBuntdbControl':go_result('baseline-buntdb.jsonl',['TestVariousTx']),
    'knownBaselineFailure':'TTL=0 immediate expiration assertion at buntdb_test.go:666 also fails on untouched v1.3.2; expiration semantics unchanged.',
    'limits':['No physical power-loss or real disk-full fault injection.','Windows local filesystem tests do not cover every antivirus/older Windows/filesystem combination.','Package installation/rollback smoke is executed separately against the finished archive.']}
stage=Path(tempfile.mkdtemp(prefix='upload-',dir=area));(stage/'core').mkdir();(stage/'tools').mkdir()
runtime=['骰娘好感度小游戏合集2.js','renderer/server.js','renderer/estate_source_engine.js','renderer/package.json','renderer/package-lock.json']
rows=[]
for rel in runtime:
    dest=stage/rel;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/rel,dest)
    rows.append({'path':rel,'bytes':dest.stat().st_size,'sha256':hashlib.sha256(dest.read_bytes()).hexdigest().upper()})
shutil.copy2(binary,stage/'core'/binary.name)
shutil.copy2(root/'docs/同步落盘与AirSP自动回收-1.48.15-20261025.md',stage/'README.md')
shutil.copy2(core/'third_party/buntdb_local/LICENSE',stage/'core/BUNTDB-LICENSE.txt')
source_archive=stage/'core/AirSP-存储回收源码修复-20261025.zip'
with zipfile.ZipFile(source_archive,'w',zipfile.ZIP_DEFLATED) as output:
    for rel in ['go.mod','dice/ext.go','dice/ext_storage_lifecycle_test.go']:
        output.write(core/rel,rel)
    for file in sorted((core/'third_party/buntdb_local').iterdir()):
        if file.is_file() and (file.suffix=='.go' or file.name in ('go.mod','go.sum','LICENSE','AIRSP_CHANGES.md')):
            output.write(file,file.relative_to(core).as_posix())
old_tools=root/'tmp/跨Bot群绑定修复-20261014/上传包/tools'
for old,new in [('安装跨Bot群绑定修复.ps1','安装档案紧凑写入.ps1'),('回退跨Bot群绑定修复.ps1','回退档案紧凑写入.ps1')]:
    text=(old_tools/old).read_text(encoding='utf-8-sig').replace('backup-group-bind-','backup-profile-compact-').replace('1.48.10','1.48.15')
    (stage/'tools'/new).write_text(text,encoding='utf-8-sig')
for name in ['安装AirSP存储回收核心.ps1','只查新增写入与运行核心-只读.ps1','observe_storage_tail_readonly.py','analyze_storage_readonly.py','防膨胀加载只读诊断.txt']:
    dest=stage/'tools'/name
    if name.endswith('.ps1'):
        dest.write_text((root/'tools'/name).read_text(encoding='utf-8-sig'),encoding='utf-8-sig')
    else:shutil.copy2(root/'tools'/name,dest)
manifest={'version':'1.48.15','baseline':'1.48.14','dataIncluded':False,'dependenciesChanged':True,'pluginDependenciesChanged':False,
    'files':rows,'core':{'path':'core/'+binary.name,'bytes':build['bytes'],'sha256':build['sha256'],
    'baselineFile':'sealdice-core-v1613-AirSP-qq-chat-connectionfix-20261013.exe','baselineSha256':build['baselineSha256'],
    'version':build['version'],'repository':'sealdice-core-master_AirSP','baseCommit':'e9a1354ddc47eae8268c0a61a7444f1bf2324adb',
    'dependenciesChanged':True,'dependencyChange':'github.com/tidwall/buntdb v1.3.2 -> checked-in local safe-replacement patch'}}
(stage/'上传文件校验清单.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
(stage/'VALIDATION.json').write_text(json.dumps(validation,ensure_ascii=False,indent=2),encoding='utf-8')
archive=area/'骰娘好感度-同步落盘与AirSP自动回收-1.48.15-20261025.zip'
with zipfile.ZipFile(archive,'w',zipfile.ZIP_DEFLATED) as output:
    for file in sorted(stage.rglob('*')):
        if file.is_file():output.write(file,file.relative_to(stage).as_posix())
with zipfile.ZipFile(archive) as check:
    assert check.testzip() is None
    assert all(not {'data','.env','node_modules','.git'}.intersection(Path(name).parts) for name in check.namelist())
result={'archive':str(archive),'staging':str(stage),'bytes':archive.stat().st_size,
        'sha256':hashlib.sha256(archive.read_bytes()).hexdigest().upper(),'coreSha256':build['sha256']}
(area/'package.json').write_text(json.dumps(result,ensure_ascii=True,indent=2),encoding='utf-8')
(area/'validation-summary.json').write_text(json.dumps(validation,ensure_ascii=False,indent=2),encoding='utf-8')
print(json.dumps(result,ensure_ascii=True))
