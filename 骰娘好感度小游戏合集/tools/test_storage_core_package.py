"""Actual PowerShell core-copy installer smoke; no core service is started."""
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import tempfile

root=Path(__file__).resolve().parents[1]
area=root/'tmp/storage-checkpoint-fix-20261025'
package=json.loads((area/'package.json').read_text(encoding='utf-8'))
stage=Path(package['staging'])
manifest=json.loads((stage/'上传文件校验清单.json').read_text(encoding='utf-8'))
powershell=Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe'
old=root.parent/'sealdice-core-master_AirSP'/manifest['core']['baselineFile']


def invoke(script,target,success=True,mock_active=False):
    args=[str(powershell),'-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass']
    if mock_active:
        quote=lambda value:"'"+str(value).replace("'","''")+"'"
        cmd='function Get-CimInstance { [pscustomobject]@{ExecutablePath='+quote(target/old.name)+';ProcessId=123456;Name=\'sealdice-test\'} }; & '+quote(script)+' -CoreDirectory '+quote(target)
        args+=['-Command',cmd]
    else:args+=['-File',str(script),'-CoreDirectory',str(target)]
    result=subprocess.run(args,capture_output=True,timeout=30)
    assert (result.returncode==0)==success,(result.returncode,result.stdout.decode(errors='replace'),result.stderr.decode(errors='replace'))


with tempfile.TemporaryDirectory(prefix='core-package-smoke-',dir=area) as folder:
    scratch=Path(folder).resolve();assert area.resolve() in scratch.parents
    target=scratch/'existing-core';target.mkdir()
    shutil.copy2(old,target/old.name)
    sentinels={'.env':b'SYNTHETIC=preserve\r\n','data/default/test-storage.db':b'never-touch-fixture\x00\xff'}
    for rel,data in sentinels.items():
        file=target/rel;file.parent.mkdir(parents=True,exist_ok=True);file.write_bytes(data)
    installer=stage/'tools/安装AirSP存储回收核心.ps1'
    invoke(installer,target)
    binary=target/Path(manifest['core']['path']).name
    assert hashlib.sha256(binary.read_bytes()).hexdigest().upper()==manifest['core']['sha256']
    assert hashlib.sha256((target/old.name).read_bytes()).hexdigest().upper()==manifest['core']['baselineSha256']
    invoke(installer,target)  # Idempotent while stopped.
    invoke(installer,target,success=False,mock_active=True)
    for rel,data in sentinels.items():assert (target/rel).read_bytes()==data
    damaged=scratch/'damaged';(damaged/'tools').mkdir(parents=True);(damaged/'core').mkdir()
    shutil.copy2(installer,damaged/'tools'/installer.name)
    shutil.copy2(stage/'上传文件校验清单.json',damaged/'上传文件校验清单.json')
    (damaged/manifest['core']['path']).write_bytes(b'bad-core-fixture')
    invoke(damaged/'tools'/installer.name,target,success=False)
    assert hashlib.sha256(binary.read_bytes()).hexdigest().upper()==manifest['core']['sha256']
    wrong=scratch/'wrong-core';wrong.mkdir();(wrong/old.name).write_bytes(b'wrong-baseline-fixture')
    invoke(installer,wrong,success=False)
    assert not (wrong/binary.name).exists()
    for rel,data in sentinels.items():assert (target/rel).read_bytes()==data
    result={'ok':True,'shell':'Windows PowerShell 5.1','newExeCopiedAndVerified':True,
        'originalExeAndDataUnchanged':True,'idempotent':True,'mockedActiveProcessRejected':True,
        'tamperedCoreRejected':True,'wrongBaselineRejected':True,'noCoreServiceStarted':True,
        'archiveSha256':hashlib.sha256(Path(package['archive']).read_bytes()).hexdigest().upper()}
    (area/'core-installation-smoke.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result))
