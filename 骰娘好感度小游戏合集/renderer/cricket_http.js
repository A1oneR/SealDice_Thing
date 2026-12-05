'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {Worker}=require('node:worker_threads');
const {buildFunLeaderboards}=require('./cricket_combat_stats');

function createCricketHttp({cricket,estateEngine,readJson,sendJson,secret,getSession,getProfile}) {
  const streams=new Set(),cache=new Map(),inflight=new Map(),openings=new Map();
  let updating=false,oddsWorkers=0,nextCombatBackfill=0;
  const readonly=new Set(['status','roster','report','stats','combat-stats']);
  const webAllowed=new Set(['join','support','claim']);
  const page=()=>fs.readFileSync(path.join(__dirname,'cricket_watch.html'));
  const browser=()=>fs.readFileSync(path.join(__dirname,'cricket_watch.js'));
  const validId=id=>/^[a-f0-9]{24}$/.test(id||'');

  function pulseStreams() {
    for (const stream of streams) {
      if (stream.res.destroyed) {streams.delete(stream);continue;}
      if (stream.res.writableNeedDrain) continue;
      try {
        const m=cricket.find(stream.id);
        const state=cricket.snapshot(m,null,null,stream.tick);
        const version=[state.phase,state.round?.id,state.round?.frame?.tick,state.round?.winner].join('/');
        if (stream.version===version) {
          if (Date.now()-stream.lastSent>13000) {stream.res.write(': ping\n\n');stream.lastSent=Date.now();}
          continue;
        }
        stream.res.write('data: '+JSON.stringify({ok:true,...state})+'\n\n');
        stream.version=version;stream.lastSent=Date.now();stream.tick=state.round?.frame?.tick||0;
        if (['finished','cancelled'].includes(state.phase)) {stream.res.end();streams.delete(stream);}
      } catch (_) {stream.res.end();streams.delete(stream);}
    }
  }
  const pulse=setInterval(async()=>{
    if (updating) {pulseStreams();return;}
    updating=true;
    try {
      for (const id of cricket.due()) {
        const candidate=cricket.find(id);
        const canStart=candidate.phase==='intermission'||candidate.phase==='registration'&&Object.keys(candidate.players).length>=2;
        const prepared=canStart?await prepareOdds(candidate.count,undefined,cricket.previousRoundSetup(candidate.group)):undefined;
        await estateEngine.transactWeb({id:'cricket-timer',mutate:true,work:()=>{
          cricket.update(id,prepared);
          return {status:200,body:{ok:true}};
        }});
      }
      if (cricket.legacyPending()&&Date.now()>=nextCombatBackfill) {
        nextCombatBackfill=Date.now()+2000;
        await estateEngine.transactWeb({id:'cricket-combat-backfill',mutate:true,work:()=>{
          cricket.backfillCombat(4);
          return {status:200,body:{ok:true}};
        }});
      }
    } catch (error) {console.error('[Cricket commit]',error.message);}
    finally {updating=false;pulseStreams();}
  },100);
  pulse.unref();

  async function prepareOdds(count,teams,previous,boss) {
    if (oddsWorkers>=2) throw Object.assign(Error('配队计算繁忙，请稍后重试'),{status:503});
    oddsWorkers++;
    try {
      const worker=new Worker(path.join(__dirname,'cricket_odds.js'),{workerData:{count,teams,previous,boss},resourceLimits:{maxOldGenerationSizeMb:64}});
      return await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{worker.terminate();reject(Error('配队计算超时'));},7000);
        worker.once('message',data=>{clearTimeout(timer);if(data.ok)resolve(data.value);else reject(Error(data.error));});
        worker.once('error',error=>{clearTimeout(timer);reject(error);});
        worker.once('exit',()=>{clearTimeout(timer);reject(Error('配队工作进程未返回结果'));});
      });
    } finally {oddsWorkers--;}
  }

  function encode(id,round) {
    const key=id+'/'+round;
    if (cache.has(key)) return Promise.resolve(cache.get(key));
    if (inflight.has(key)) return inflight.get(key);
    if (inflight.size>=2) throw Object.assign(Error('战报渲染繁忙，请稍后再取'),{status:503});
    const data=cricket.replay(id,round||undefined);
    const worker=new Worker(path.join(__dirname,'cricket_gif.js'),{workerData:data,resourceLimits:{maxOldGenerationSizeMb:128}});
    const pending=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{worker.terminate();reject(Error('GIF 渲染超时'));},15000);
      worker.once('message',value=>{
        clearTimeout(timer);
        const buffer=Buffer.from(value);
        if (buffer.length>2_500_000) {reject(Error('GIF 超过发送预算'));return;}
        cache.set(key,buffer);
        if (cache.size>8) cache.delete(cache.keys().next().value);
        resolve(buffer);
      });
      worker.once('error',error=>{clearTimeout(timer);reject(error);});
      worker.once('exit',()=>{clearTimeout(timer);reject(Error('GIF 工作进程未返回图像'));});
    }).finally(()=>inflight.delete(key));
    inflight.set(key,pending);
    return pending;
  }

  async function executeMatchTransaction({group,actor,admin,action,options,id,requestId,prepared}) {
    if (!/^[A-Za-z0-9_-]{8,100}$/.test(requestId||'')) throw Error('缺少操作凭据');
    const result=await estateEngine.transactWeb({
      id:actor,
      requestId,
      fingerprint:JSON.stringify([group,action,id,options]),
      mutate:true,
      work:()=>{
        const value=cricket.command({group,actor,admin,action,options,id},prepared);
        return {status:200,body:{ok:true,id:value.match.id,remaining:value.remaining,existing:value.existing}};
      }
    });
    const match=cricket.find(result.body.id,group);
    return {status:result.status,body:{...result.body,duplicate:!!result.duplicate,match:cricket.snapshot(match,actor)}};
  }

  async function openMatch(body) {
    const group=cricket.canonicalGroup(body.group);
    while (openings.has(group)) await openings.get(group).catch(()=>{});
    const pending=(async()=>{
      const options=body.options||{};
      const prepared=!cricket.activeMatch(group)&&options.mode!=='tournament'
        ? await prepareOdds(options.count,options.teams,cricket.previousRoundSetup(group),options.boss?{boss:true,bossId:options.bossId}:undefined) : undefined;
      return executeMatchTransaction({...body,prepared});
    })();
    openings.set(group,pending);
    try {return await pending;}
    finally {openings.delete(group);}
  }

  function resolveWebProfile(playerId) {
    const actor=cricket.canonicalActor(playerId);
    const profile=typeof getProfile==='function'?getProfile(actor):null;
    return {actor,profile};
  }

  async function route(req,res,url) {
    const pathname=url.pathname;
    if (pathname==='/estate/cricket/arena.webp') {
      if (req.method!=='GET') {sendJson(res,405,{ok:false,error:'不支持的方法'});return true;}
      try {
        const art=await fs.promises.readFile(path.join(__dirname,'assets','cricket-arena.webp'));
        res.writeHead(200,{'Content-Type':'image/webp','Cache-Control':'public, max-age=86400'});
        res.end(art);
      } catch (_) {sendJson(res,404,{ok:false,error:'找不到大厅背景'});}
      return true;
    }
    if (pathname==='/estate/cricket/'||pathname==='/estate/cricket/watch.js') {
      if (req.method!=='GET') {sendJson(res,405,{ok:false,error:'不支持的方法'});return true;}
      const script=pathname.endsWith('.js');
      res.writeHead(200,{'Content-Type':script?'text/javascript; charset=utf-8':'text/html; charset=utf-8','Cache-Control':'no-cache','Referrer-Policy':'no-referrer'});
      res.end(script?browser():page());
      return true;
    }
    if (!pathname.startsWith('/api/cricket/')) return false;
    res.setHeader('Cache-Control','no-store');
    try {
      if (pathname==='/api/cricket/plugin') {
        if (req.method!=='POST') {sendJson(res,405,{ok:false,error:'不支持的方法'});return true;}
        const key=secret();
        if (!key||req.headers['x-estate-plugin-key']!==key) {sendJson(res,403,{ok:false,error:'请先通过庄园网页初始化联动'});return true;}
        const body=await readJson(req);
        if (typeof body.group!=='string'||!body.group||body.group.length>120||typeof body.actor!=='string'||!body.actor||body.actor.length>120||body.id&&!validId(body.id)) throw Error('赛事身份无效');
        if (readonly.has(body.action)) {sendJson(res,200,{ok:true,...cricket.command(body)});return true;}
        const tx=body.action==='open'?await openMatch(body):await executeMatchTransaction(body);
        sendJson(res,tx.status,tx.body);
        return true;
      }
      if (pathname==='/api/cricket/web/stats') {
        if (req.method!=='GET') {sendJson(res,405,{ok:false,error:'不支持的方法'});return true;}
        const sess=typeof getSession==='function'?getSession(req):null;
        if (!sess||sess.guest) {sendJson(res,401,{ok:false,error:'请先登录庄园账号'});return true;}
        sendJson(res,200,{ok:true,stats:cricket.statsFor(sess.playerId)});
        return true;
      }
      if (pathname==='/api/cricket/web/me') {
        if (req.method!=='GET') {sendJson(res,405,{ok:false,error:'不支持的方法'});return true;}
        const sess=typeof getSession==='function'?getSession(req):null;
        if (!sess) {sendJson(res,401,{ok:false,error:'请先登录庄园账号'});return true;}
        const id=url.searchParams.get('id');
        if (!validId(id)) throw Error('赛事链接无效');
        const match=cricket.find(id);
        const {actor,profile}=resolveWebProfile(sess.playerId);
        const authorized=cricket.hasGroupAccess(match,actor);
        sendJson(res,200,{
          ok:true,
          player:{id:actor,name:profile?.name||sess.playerName,coins:Number(profile?.coins||0),registered:!!profile?.registered},
          authorized,
          match:cricket.snapshot(match,actor)
        });
        return true;
      }
      if (pathname==='/api/cricket/web/action') {
        if (req.method!=='POST') {sendJson(res,405,{ok:false,error:'不支持的方法'});return true;}
        const body=await readJson(req);
        const sess=typeof getSession==='function'?getSession(req,body):null;
        if (!sess) {sendJson(res,401,{ok:false,error:'请先使用庄园账号登录'});return true;}
        if (!validId(body.id)) throw Error('赛事链接无效');
        if (!webAllowed.has(body.action)) throw Error('网页端仅支持报名、支持/撤注或领取');
        const match=cricket.find(body.id);
        const {actor,profile}=resolveWebProfile(sess.playerId);
        if (!profile?.registered) {sendJson(res,403,{ok:false,error:'请先在 QQ 完成注册并同步庄园档案'});return true;}
        if (!cricket.hasGroupAccess(match,actor)) {
          sendJson(res,403,{ok:false,error:'尚未同步本场赛事所在 QQ 群权限，请先在比赛群发送【.斗蛐蛐 观战】或【.庄园 网页】'});
          return true;
        }
        const tx=await executeMatchTransaction({
          group:match.group,actor,admin:false,action:body.action,
          options:body.options||{},id:match.id,requestId:body.requestId
        });
        const updated=resolveWebProfile(actor).profile;
        sendJson(res,tx.status,{
          ...tx.body,
          player:{id:actor,name:updated?.name||sess.playerName,coins:Number(updated?.coins||0),registered:!!updated?.registered},
          authorized:true
        });
        return true;
      }
      if (req.method!=='GET') {sendJson(res,405,{ok:false,error:'不支持的方法'});return true;}
      if (pathname==='/api/cricket/monster-stats') {
        const stats=cricket.combatOverview();
        sendJson(res,200,{ok:true,stats,boards:buildFunLeaderboards(stats)});
        return true;
      }
      const id=url.searchParams.get('id'),round=url.searchParams.get('round');
      if (!validId(id)||round&&!validId(round)) throw Error('赛事链接无效');
      if (pathname==='/api/cricket/state') {
        const match=cricket.find(id),since=Math.max(0,Number(url.searchParams.get('since'))||0);
        sendJson(res,200,{ok:true,...cricket.snapshot(match,null,round,since)});
      } else if (pathname==='/api/cricket/round-stats') {
        sendJson(res,200,{ok:true,report:cricket.roundReport(id,round)});
      } else if (pathname==='/api/cricket/events') {
        cricket.find(id);
        if (streams.size>=80) {sendJson(res,503,{ok:false,error:'请使用轮询观战'});return true;}
        res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','X-Accel-Buffering':'no','Connection':'keep-alive','Referrer-Policy':'no-referrer'});
        res.write(': connected\n\n');
        const stream={id,res,tick:0,version:'',lastSent:Date.now()};
        streams.add(stream);
        res.on('close',()=>streams.delete(stream));
        pulseStreams();
      } else if (pathname==='/api/cricket/gif') {
        const match=cricket.find(id);
        const played=round||match.rounds.filter(r=>r.winner).at(-1)?.id;
        if (!played) throw Error('尚无已结算回合');
        const gif=await encode(id,played);
        if (url.searchParams.get('encoding')==='base64') sendJson(res,200,{ok:true,base64:gif.toString('base64'),round:played,width:gif.readUInt16LE(6),height:gif.readUInt16LE(8)});
        else {res.writeHead(200,{'Content-Type':'image/gif','Content-Length':gif.length});res.end(gif);}
      } else sendJson(res,404,{ok:false,error:'赛事接口不存在'});
    } catch (error) {if (!res.headersSent) sendJson(res,error.status||400,{ok:false,error:error.message});else res.end();}
    return true;
  }
  return route;
}

module.exports={createCricketHttp};
