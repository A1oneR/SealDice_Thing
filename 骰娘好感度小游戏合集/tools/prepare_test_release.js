'use strict';
const fs=require('node:fs'),path=require('node:path');const root=path.resolve(__dirname,'..');
for(const file of ['骰娘好感度小游戏合集2.js']){const p=path.join(root,file),s=fs.readFileSync(p,'utf8');fs.writeFileSync(p,s.replace('// @version      1.48.1','// @version      1.48.2').replace("const VERSION = '1.48.1'","const VERSION = '1.48.2'"));}
for(const file of ['renderer/estate_console.html','renderer/server.js','renderer/estate_domain_client.js','renderer/arcade_domain_client.js','renderer/leisure_domain_client.js','renderer/cards_domain_client.js','renderer/browser_canvas.js','tools/build_browser_canvas.py','tools/检查庄园界面版本.ps1','tests/leisure_source_api.test.js']){const p=path.join(root,file);fs.writeFileSync(p,fs.readFileSync(p,'utf8').replaceAll('20261011-responsive-ui','20261013-economy-ws').replaceAll('20261012-native-finish','20261013-economy-ws'));}
const file=path.join(root,'renderer/package.json'),pkg=JSON.parse(fs.readFileSync(file));pkg.version='1.48.2';fs.writeFileSync(file,JSON.stringify(pkg,null,2)+'\n');
const lockFile=path.join(root,'renderer/package-lock.json'),lock=JSON.parse(fs.readFileSync(lockFile));lock.version=lock.packages[''].version='1.48.2';fs.writeFileSync(lockFile,JSON.stringify(lock,null,2)+'\n');
console.log('Prepared 1.48.2 test release and coherent browser cache keys.');
