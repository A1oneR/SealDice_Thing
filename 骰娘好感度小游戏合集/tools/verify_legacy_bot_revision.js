'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),vm=require('node:vm'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),output=path.join(root,'tmp/经济WS与FUT-20261011');
const files=['骰娘好感度小游戏合集2.js','renderer/blackjack_engine.js','renderer/fourknife_engine.js','renderer/demon_engine.js','renderer/legacy_game_observer.js','renderer/legacy_bot_replay_http.js','renderer/tabletop_bot_replay.js','renderer/web_games_router.js','renderer/server.js','renderer/estate_console.html',
 'tests/legacy_bot_replay.test.js','tests/legacy_bot_replay_realtime.test.js','tests/legacy_bot_replay_frontend.test.js','tests/tabletop_process_restart.test.js','tests/helpers/restart_server_child.js','tests/web_login_handoff.test.js','tests/estate_web_console.test.js','tests/logai_prompt_transactions.test.js','tests/demon_source_rules.test.js','tests/demon_elimination_process_restart.test.js',
 'tools/test_legacy_bot_ws_browser.js','tools/test_process_restart_ws_browser.js','tools/test_realtime_heartbeat_live.js','tools/verify_legacy_bot_revision.js',
 'docs/旧桌游回放与服务重启-20261012.md','docs/首次网页账本交接保护-20261012.md','docs/恶魔淘汰席位恢复结算-20261012.md','docs/开发进度总览-20261012.md','docs/统一经济与WS开发检查点-20261011.md'];
const digest=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const syntax=[];for(const relative of files.filter(p=>p.endsWith('.js'))){
 const result=spawnSync(process.execPath,['--check',path.join(root,relative)],{encoding:'utf8',windowsHide:true});if(result.status!==0)throw Error(relative+': '+result.stderr);syntax.push({file:relative,ok:true});
}
const html=fs.readFileSync(path.join(root,'renderer/estate_console.html'),'utf8');let count=0;
for(const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))if(match[1].trim()){new vm.Script(match[1]);count++;}
syntax.push({file:'renderer/estate_console.html',inlineScripts:count,ok:true});fs.writeFileSync(path.join(output,'legacy-bot-handoff-syntax.json'),JSON.stringify(syntax,null,2));
const preserved=path.join(output,'group-binding-local-data-after-unisolated-run'),local=[];
for(const file of ['estate_profiles.json','estate_rules_world.json','estate_sessions.json','plugin_config.json','web_guest_signing.key']){
 const current=path.join(root,'renderer/data',file),saved=path.join(preserved,file),same=digest(current)===digest(saved);
 local.push({file,unchangedSinceSavedLocalData:same});if(!same)throw Error('Local data differs from saved after-run snapshot: '+file);
}
fs.writeFileSync(path.join(output,'legacy-bot-handoff-local-data-check.json'),JSON.stringify(local,null,2));
const revision=path.join(output,'legacy-bot-handoff-revision'),manifest=[];fs.mkdirSync(revision,{recursive:true});
for(const relative of files){const source=path.join(root,relative),copy=path.join(revision,relative);fs.mkdirSync(path.dirname(copy),{recursive:true});fs.copyFileSync(source,copy);const hash=digest(source);if(digest(copy)!==hash)throw Error('Revision differs: '+relative);manifest.push({file:relative,bytes:fs.statSync(source).size,sha256:hash});}
fs.writeFileSync(path.join(revision,'manifest.json'),JSON.stringify(manifest,null,2));console.log(JSON.stringify({syntax:syntax.length,revisionFiles:manifest.length,localDataUnchanged:local.every(p=>p.unchangedSinceSavedLocalData)}));
