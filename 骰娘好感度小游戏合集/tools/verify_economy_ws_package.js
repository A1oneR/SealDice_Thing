'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{fork,spawnSync}=require('node:child_process');
if(process.argv[2]==='--child'){
  const root=path.resolve(process.argv[3]);
  for(const name of ['ws','@napi-rs/canvas'])assert.ok(require.resolve(name,{paths:[path.join(root,'renderer')]}).startsWith(path.join(root,'renderer','node_modules')+path.sep),'Dependency must be from this package');
  const {server}=require(path.join(root,'renderer/server.js'));server.listen(0,'127.0.0.1',()=>process.send({port:server.address().port}));
}else{
 (async()=>{
  const root=path.resolve(process.argv[2]),manifest=JSON.parse(fs.readFileSync(path.join(root,'上传文件校验清单.json'),'utf8').replace(/^\uFEFF/,'')),dir=fs.mkdtempSync(path.join(os.tmpdir(),'packaged-estate-'));let child;const hashes=[];
  try{
   for(const row of manifest.files){const file=path.resolve(root,row.path);assert.ok(file.startsWith(root+path.sep));const bytes=fs.readFileSync(file);assert.equal(bytes.length,row.bytes);assert.equal(crypto.createHash('sha256').update(bytes).digest('hex').toUpperCase(),row.sha256.toUpperCase());hashes.push(row.path);}
   assert.ok(!hashes.some(name=>/^renderer\/data\//.test(name)));assert.equal(JSON.parse(fs.readFileSync(path.join(root,'renderer/package.json'),'utf8')).version,manifest.version);assert.ok(fs.readFileSync(path.join(root,'骰娘好感度小游戏合集2.js'),'utf8').includes("const VERSION = '"+manifest.version+"';"));
   for(const row of manifest.files.filter(row=>row.path.endsWith('.js')&&!row.path.includes('node_modules'))){const checked=spawnSync(process.execPath,['--check',path.join(root,row.path)],{encoding:'utf8',windowsHide:true});assert.equal(checked.status,0,checked.stderr);}
   const ps=manifest.files.filter(row=>row.path.endsWith('.ps1')).map(row=>path.join(root,row.path));
   const paths=ps.map(p=>"'"+p.replaceAll("'","''")+"'").join(',');
   const parser=spawnSync('powershell.exe',['-NoProfile','-Command',`$bad=$false;foreach($p in @(${paths})){$tokens=$null;$errs=$null;[Management.Automation.Language.Parser]::ParseFile($p,[ref]$tokens,[ref]$errs)|Out-Null;if($errs){$bad=$true;$errs|ForEach-Object{$_.Message}}};if($bad){exit 1}`],{encoding:'utf8',windowsHide:true});assert.equal(parser.status,0,parser.stdout+parser.stderr);
   child=fork(__filename,['--child',root],{env:{...process.env,AFF_ESTATE_DATA_DIR:dir,NODE_PATH:''},execArgv:[],stdio:['ignore','pipe','pipe','ipc'],windowsHide:true});let logs='';child.stdout.on('data',b=>logs+=b);child.stderr.on('data',b=>logs+=b);
   const port=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Packaged server timeout '+logs.slice(-1000))),30000);child.once('message',m=>{clearTimeout(timer);resolve(m.port);});child.once('exit',code=>{clearTimeout(timer);reject(Error('Packaged server exited '+code+' '+logs.slice(-1000)));});child.once('error',reject);});const base='http://127.0.0.1:'+port;
   const health=await(await fetch(base+'/health')).json();assert.equal(health.estateRealtime,'ws-v1');assert.equal(health.estateQQGames,'source-v1');assert.equal(health.estateUi,'20261013-fx-intent-heart');
   const html=await(await fetch(base+'/estate/')).text();assert.ok(html.includes('native_games_client.js?v=20261013-fx-intent-heart'));
   for(const url of ['/estate/native_games_client.js?v=20261013-fx-intent-heart','/estate/estate_domain_client.js?v=20261013-fx-intent-heart','/estate/browser_canvas.js?v=20261013-fx-intent-heart','/estate/canvas-art/alchemy/water.png']){const response=await fetch(base+url);assert.equal(response.status,200,url);assert.ok((await response.arrayBuffer()).byteLength>100);}
   const check=spawnSync('powershell.exe',['-NoProfile','-ExecutionPolicy','Bypass','-File',path.join(root,'tools/检查庄园界面版本.ps1'),'-BaseUrl',base],{encoding:'utf8',windowsHide:true,timeout:30000});assert.equal(check.status,0,check.stdout+check.stderr);const status=JSON.parse(check.stdout.replace(/^\uFEFF/,''));assert.equal(status.allOk,true,JSON.stringify(status));
   const WS=require(require.resolve('ws',{paths:[path.join(root,'renderer')]})),ws=new WS(base.replace('http:','ws:')+'/api/realtime');await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Packaged WS handshake timeout')),5000);ws.once('open',()=>{clearTimeout(timer);ws.terminate();resolve();});ws.once('error',reject);});
   const result={version:manifest.version,verifiedFiles:hashes.length,isolatedStartup:true,ownOfflineDependencies:true,windowsPowerShellSyntax:true,httpAssets:true,websocketHandshake:true,versionCheckAllOk:true,containsServerData:false};fs.writeFileSync(path.join(path.dirname(root),'package-smoke-report.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
  }finally{if(child&&child.exitCode===null&&child.signalCode===null){const ended=new Promise(resolve=>child.once('exit',resolve));child.kill('SIGKILL');await ended;}fs.rmSync(dir,{recursive:true,force:true});}
 })().catch(error=>{console.error(error);process.exitCode=1;});
}
