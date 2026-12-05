'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
process.env.AFF_ESTATE_DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'codex-auction-api-'));
const {server,estateProfiles,estateSessions}=require('../renderer/server');
test('已登录竞拍钱包、文件托管账本、匿名越权拒绝和私图保护',async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const token='auction-test-session', id='signed_user';
  estateSessions.set(token,{playerId:id,playerName:'已登录玩家',expiresAt:Date.now()+60000});
  estateProfiles.set(id,{id,name:'已登录玩家',coins:500,affection:10,stats:{}});
  async function call(route,body,auth=true){
    const headers={'Content-Type':'application/json'};if(auth)headers.Authorization='Bearer '+token;
    const response=await fetch(base+route,{headers,method:body?'POST':'GET',body:body?JSON.stringify(body):undefined});
    return {status:response.status,json:await response.json()};
  }
  try{
    const created=await call('/api/room/create',{gameType:'auction',maxPlayers:8,entryFee:999,hostId:'spoof',gameMode:'新手仓'});
    assert.equal(created.json.room.hostId,id);assert.equal(created.json.room.entryFee,0);const roomId=created.json.room.id;
    const start=await call('/api/room/action',{roomId,action:'start'});assert.equal(start.json.ok,true);
    const bid=await call('/api/room/action',{roomId,action:'bid',amount:200000});assert.equal(bid.json.ok,true);assert.equal(estateProfiles.get(id).coins,480);
    const saved=JSON.parse(fs.readFileSync(path.join(process.env.AFF_ESTATE_DATA_DIR,'estate_profiles.json'),'utf8'));
    assert.equal(saved[id].coins,480);assert.equal(saved[id].webAuctionEscrow[roomId],20);
    const spoof=await call('/api/room/action',{roomId,actorId:id,action:'pass'},false);assert.equal(spoof.status,401);assert.equal(estateProfiles.get(id).coins,480);
    const privateRead=await call('/api/room/state?roomId='+roomId+'&playerId='+id,undefined,false);
    assert.equal(privateRead.status,401);assert.equal(privateRead.json.auctionState,undefined);
    const own=await call('/api/room/state?roomId='+roomId);assert.equal(own.json.auctionState.ownBid,200000);
    assert.equal((await call('/api/room/join',{roomId,playerId:id},false)).status,401);
    const practice=await call('/api/auction/single/state');assert.equal(practice.status,200);
    assert.equal((await call('/api/auction/single/state?playerId='+id,undefined,false)).status,401);
    assert.equal((await call('/api/auction/single/action',{playerId:id,action:'pass'},false)).status,401);
    const pass=await call('/api/room/action',{roomId,action:'pass'});assert.equal(pass.json.ok,true);assert.equal(estateProfiles.get(id).coins,500);
    assert.equal(estateProfiles.get(id).webAuctionEscrow[roomId],undefined);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test('真实服务启动从持久化档案回收丢失房间托管，再次启动不重复退款',()=>{
  const {execFileSync}=require('node:child_process');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'codex-auction-recovery-'));
  const file=path.join(dir,'estate_profiles.json');
  fs.writeFileSync(file,JSON.stringify({recover:{id:'recover',name:'恢复测试',coins:480,affection:0,webAuctionEscrow:{lostRoom:20},stats:{}}}));
  const serverPath=path.join(__dirname,'../renderer/server.js');
  const code='const app=require('+JSON.stringify(serverPath)+'); console.log("RECOVER="+app.estateProfiles.get("recover").coins);';
  for(let i=0;i<2;i++){
    const output=execFileSync(process.execPath,['-e',code],{env:{...process.env,AFF_ESTATE_DATA_DIR:dir},encoding:'utf8'});
    assert.match(output,/RECOVER=500/);const profile=JSON.parse(fs.readFileSync(file,'utf8')).recover;
    assert.equal(profile.coins,500);assert.deepEqual(profile.webAuctionEscrow,{});
  }
});
