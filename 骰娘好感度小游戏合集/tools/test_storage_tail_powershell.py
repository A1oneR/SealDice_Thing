"""PowerShell 5.1 entrypoint smoke test; synthetic database only."""
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time

from test_analyze_storage_readonly import record

root=Path(__file__).resolve().parents[1]
area=root/'tmp/storage-tail-check-20261025'
package=json.loads((area/'package.json').read_text(encoding='utf-8'))
stage=Path(package['staging'])
with tempfile.TemporaryDirectory(prefix='tail-ps-smoke-',dir=area) as folder:
    core=Path(folder)/'core'
    database=core/'data/default/extensions/骰娘好感度（小游戏合集）/storage.db'
    database.parent.mkdir(parents=True)
    original=b'invalid-old-prefix-not-to-be-scanned'*5000
    database.write_bytes(original)
    js=core/'data/default/scripts/骰娘好感度小游戏合集2.js'
    js.parent.mkdir(parents=True)
    shutil.copy2(root/'骰娘好感度小游戏合集2.js',js)
    powershell=Path(os.environ['SystemRoot'])/'System32/WindowsPowerShell/v1.0/powershell.exe'
    child=subprocess.Popen([str(powershell),'-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass',
        '-File',str(stage/'只查新增写入与运行核心-只读.ps1'),'-CoreDirectory',str(core),
        '-Python',sys.executable,'-Seconds','1'],stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    host_lines=[child.stdout.readline(),child.stdout.readline()]
    assert all(host_lines),host_lines
    appended=[]
    def produce():
        for index in range(30):
            profile={'id':'private-fixture-user','coins':500,
                'estate':{'industry':{'machines':{},'lastTick':index},
                          'warehouseLots':{'private-item':[{'source':'self','count':2,'cost':0,'storedAt':1,'protected':True}]}}}
            data=record(b'set',b'aff.profile.v1:private-fixture-user',json.dumps(profile).encode())
            with database.open('ab') as stream:
                stream.write(data)
            appended.append(data)
            time.sleep(.1)
    thread=threading.Thread(target=produce);thread.start()
    output,errors=child.communicate(timeout=30);thread.join()
    assert child.returncode==0,errors.decode(errors='replace')
    report=json.loads(output.decode('utf-8',errors='replace'))
    observed=report['observation']
    assert observed['complete'],observed
    assert observed['newAppendedBytes']>0 and observed['profileWriterCountObserved']==1
    assert observed['parsedRecordBytes']==observed['newAppendedBytes']
    assert report['onDiskScriptCandidates'][0]['versionOnDisk']=='1.48.14'
    assert report['onDiskScriptCandidates'][0]['hasWarehouseBatchPolicy'] is True
    assert database.read_bytes()==original+b''.join(appended)
    assert js.read_bytes()==(root/'骰娘好感度小游戏合集2.js').read_bytes()
    for secret in ('private-fixture-user','private-item'):
        assert secret not in json.dumps(report)
    result={'ok':True,'shell':'Windows PowerShell 5.1','syntheticOnly':True,
            'oldHistoryNotParsed':True,'noDatabaseCopies':True,'controlledDatabaseBytesUnchanged':True,
            'privateValuesNotOutput':True,'observedNewBytes':observed['newAppendedBytes'],
            'packageSha256':hashlib.sha256(Path(package['archive']).read_bytes()).hexdigest()}
    (area/'powershell-smoke.json').write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result))
