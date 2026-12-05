'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'estate-package-install-')),pkg=path.join(dir,'bundle'),target=path.join(dir,'server'),files=['renderer/server.js','renderer/new-module.js'];
try{
 for(const root of [pkg,target]){fs.mkdirSync(path.join(root,'renderer/data'),{recursive:true});fs.mkdirSync(path.join(root,'tools'),{recursive:true});}
 for(const name of ['安装经济WS测试包.ps1','回退经济WS测试包.ps1'])fs.copyFileSync(path.join(__dirname,name),path.join(pkg,'tools',name));
 fs.writeFileSync(path.join(target,'renderer/server.js'),'old-server');fs.writeFileSync(path.join(target,'renderer/data/sentinel.json'),'keep-server-data');
 for(const file of files)fs.writeFileSync(path.join(pkg,file),'new-'+file);
 const rows=files.map(file=>{const bytes=fs.readFileSync(path.join(pkg,file));return {path:file,bytes:bytes.length,sha256:crypto.createHash('sha256').update(bytes).digest('hex')};});
 const manifest={version:'1.48.2',files:rows},manifestFile=path.join(pkg,'上传文件校验清单.json');fs.writeFileSync(manifestFile,JSON.stringify(manifest));
 const run=(name,...args)=>spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(pkg,'tools',name),...args],{encoding:'utf8',windowsHide:true,timeout:30000});
 let result=run('安装经济WS测试包.ps1','-TargetRoot',target);assert.equal(result.status,0,result.stdout+result.stderr);
 assert.equal(fs.readFileSync(path.join(target,'renderer/server.js'),'utf8'),'new-renderer/server.js');assert.equal(fs.readFileSync(path.join(target,'renderer/data/sentinel.json'),'utf8'),'keep-server-data');
 const backup=path.join(target,fs.readdirSync(target).find(name=>name.startsWith('backup-economy-ws-')));assert.ok(backup);
 result=run('回退经济WS测试包.ps1','-BackupRoot',backup);assert.equal(result.status,0,result.stdout+result.stderr);assert.equal(fs.readFileSync(path.join(target,'renderer/server.js'),'utf8'),'old-server');assert.equal(fs.readFileSync(path.join(target,'renderer/data/sentinel.json'),'utf8'),'keep-server-data');
 fs.writeFileSync(manifestFile,JSON.stringify({version:'1.48.2',files:[{path:'../escape.js',bytes:0,sha256:''}]}));assert.notEqual(run('安装经济WS测试包.ps1','-TargetRoot',target).status,0);assert.equal(fs.existsSync(path.join(dir,'escape.js')),false);
 fs.writeFileSync(manifestFile,JSON.stringify(manifest));fs.writeFileSync(path.join(pkg,files[0]),'corrupted');assert.notEqual(run('安装经济WS测试包.ps1','-TargetRoot',target).status,0);assert.equal(fs.readFileSync(path.join(target,'renderer/server.js'),'utf8'),'old-server');
 console.log(JSON.stringify({windowsPowerShell:true,install:true,rollback:true,serverDataPreserved:true,traversalRejected:true,corruptPackageRejectedBeforeWrite:true}));
}finally{fs.rmSync(dir,{recursive:true,force:true});}
