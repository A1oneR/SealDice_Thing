'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const [patch,target,full]=process.argv.slice(2).map(p=>path.resolve(p));
const manifest=root=>JSON.parse(fs.readFileSync(path.join(root,'上传文件校验清单.json'),'utf8').replace(/^\uFEFF/,''));
const digest=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase();
const previous=manifest(target),expected=manifest(full),sentinel=path.join(target,'renderer/data/patch-check-sentinel.json');
fs.mkdirSync(path.dirname(sentinel),{recursive:true});fs.writeFileSync(sentinel,'keep-existing-server-data');
function run(name,args){const result=spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(patch,'tools',name),...args],{encoding:'utf8',windowsHide:true,timeout:30000});assert.equal(result.status,0,result.stdout+result.stderr);}
run('安装经济WS测试包.ps1',['-TargetRoot',target]);
for(const row of expected.files)assert.equal(digest(path.join(target,row.path)),row.sha256.toUpperCase(),row.path);
assert.equal(fs.readFileSync(sentinel,'utf8'),'keep-existing-server-data');
const backup=path.join(target,fs.readdirSync(target).find(name=>name.startsWith('backup-economy-ws-')));
run('回退经济WS测试包.ps1',['-BackupRoot',backup]);
for(const row of previous.files)assert.equal(digest(path.join(target,row.path)),row.sha256.toUpperCase(),'Rollback: '+row.path);
assert.equal(fs.readFileSync(sentinel,'utf8'),'keep-existing-server-data');
const report={version:expected.version,baseline:previous.version,windowsPowerShellInstall:true,installedFilesEqualFull:expected.files.length,rollbackFilesEqualBaseline:previous.files.length,serverDataPreserved:true};
fs.writeFileSync(path.join(path.dirname(full),'patch-install-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
