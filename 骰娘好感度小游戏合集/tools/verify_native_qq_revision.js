'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.join(root,'tmp/经济WS与FUT-20261011'),revision=path.join(out,'native-restart-revision');
const files=['骰娘好感度小游戏合集2.js','renderer/source_rules_runtime.js','renderer/qq_game_rules.js','renderer/estate_source_engine.js','renderer/estate_domain_client.js','renderer/server.js','renderer/native_games.js','renderer/native_games_client.js','renderer/estate_console.html','renderer/package.json','renderer/package-lock.json',
  'tests/native_web_games.test.js','tests/native_web_realtime.test.js','tests/native_closed_results.test.js','tests/native_bridge_natural.test.js','tests/native_terminal_identity.test.js','tests/native_process_restart.test.js','tools/test_native_qq_web_browser.js','tools/test_native_restart_browser.js','tools/verify_native_qq_revision.js',
  'docs/QQ原牌局重启与终局标识-20261012.md','docs/QQ终局记录与混合定庄-20261012.md','docs/QQ原牌局网页接续-20261012.md','docs/开发进度总览-20261012.md','docs/统一经济与WS开发检查点-20261011.md'];
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
for(const file of files.filter(file=>file.endsWith('.js'))){const check=spawnSync(process.execPath,['--check',path.join(root,file)],{encoding:'utf8',windowsHide:true});if(check.status!==0)throw Error(file+': '+check.stderr);}
let inlineScripts=0;for(const match of fs.readFileSync(path.join(root,'renderer/estate_console.html'),'utf8').matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(match[1].trim()){new vm.Script(match[1]);inlineScripts++;}
const local=[];for(const file of ['estate_profiles.json','estate_rules_world.json','estate_sessions.json','plugin_config.json','web_guest_signing.key']){
  const unchanged=hash(path.join(root,'renderer/data',file))===hash(path.join(out,'group-binding-local-data-after-unisolated-run',file));
  local.push({file,unchangedSinceSavedAfterRunSnapshot:unchanged});if(!unchanged)throw Error('Local data changed since saved after-run snapshot: '+file);
}
const manifest=[];for(const file of files){const source=path.join(root,file),target=path.join(revision,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(source,target);const digest=hash(source);if(hash(target)!==digest)throw Error('Revision differs: '+file);manifest.push({file,sha256:digest,bytes:fs.statSync(source).size});}
fs.writeFileSync(path.join(revision,'manifest.json'),JSON.stringify(manifest,null,2));
const result={syntaxFiles:files.filter(file=>file.endsWith('.js')).length,inlineScripts,revisionFiles:manifest.length,localData:local,releasePackage:false};fs.writeFileSync(path.join(out,'native-restart-verification.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
