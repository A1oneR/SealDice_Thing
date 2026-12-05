'use strict';
const {WebSocketServer,WebSocket}=require('ws');
const crypto=require('node:crypto');

function delta(before,after,path=[],result={set:[],remove:[]}) {
  if(JSON.stringify(before)===JSON.stringify(after))return result;
  if(before && after && typeof before==='object' && typeof after==='object' && !Array.isArray(before) && !Array.isArray(after)) {
    for(const name of Object.keys(before))if(!Object.hasOwn(after,name))result.remove.push([...path,name]);
    for(const name of Object.keys(after))delta(before[name],after[name],[...path,name],result);
  }else result.set.push({path,value:after});
  return result;
}

function createRealtime({server,authenticate,authorize,read,execute,clock=Date.now}) {
  const wss=new WebSocketServer({noServer:true,maxPayload:16384,perMessageDeflate:false});
  const boot=crypto.randomUUID(),streams=new Map();
  let closed=false;
  const key=(topic,subject)=>JSON.stringify([topic,subject?.playerId || '']);
  function deliver(socket,data) {
    if(socket.readyState!==WebSocket.OPEN)return;
    if(socket.bufferedAmount>2*1024*1024){socket.close(1013,'client too slow');return;}
    socket.send(JSON.stringify(data));
  }
  function valid(socket) {
    if(socket.token && !authenticate(socket.token)){socket.close(4001,'session expired');return false;}
    return true;
  }
  function stream(topic,subject) {
    const id=key(topic,subject);let entry=streams.get(id);
    if(!entry){
      if(streams.size>=1000){const idle=[...streams].find(([key])=>![...wss.clients].some(socket=>socket.subscriptions?.has(key)));if(idle)streams.delete(idle[0]);else throw Error('实时频道已满，请稍后重试');}
      entry={topic,subject,seq:0,events:[],touched:clock(),queue:Promise.resolve(),previous:null};streams.set(id,entry);
    }
    entry.touched=clock();return entry;
  }
  function packet(entry,data,type='event') {return {type,boot,topic:entry.topic,seq:entry.seq,data};}
  function permitted(entry){return !entry.retired&&streams.get(key(entry.topic,entry.subject))===entry&&authorize(entry.subject,entry.topic);}
  function retire(entry){
    const id=key(entry.topic,entry.subject);entry.retired=true;
    if(streams.get(id)!==entry)return;
    streams.delete(id);
    for(const socket of wss.clients)if(key(entry.topic,socket.subject)===id&&socket.subscriptions?.delete(id))deliver(socket,{type:'unsubscribed',topic:entry.topic,reason:'房间已关闭或您已离开'});
  }
  async function publish(topic,meta={}) {
    if(closed)return;
    for(const entry of streams.values()) {
      if(entry.topic!==topic)continue;
      if(!permitted(entry)){retire(entry);continue;}
      entry.queue=entry.queue.catch(()=>{}).then(async()=>{
        if(!permitted(entry)){retire(entry);return;}
        const state=await read(entry.subject,topic,meta);if(state==null)return;
        // Diff the same JSON shape the client receives. Optional undefined
        // properties must disappear, rather than become sets with no value.
        const data=JSON.parse(JSON.stringify(state));
        if(!permitted(entry)){retire(entry);return;}
        const event=packet(entry,entry.previous ? delta(entry.previous,data) : data);event.delta=!!entry.previous;event.seq=++entry.seq;
        entry.previous=structuredClone(data);
        entry.events.push(event);if(entry.events.length>64)entry.events.shift();
        while(entry.events.length>1 && JSON.stringify(entry.events).length>1000000)entry.events.shift();
        for(const socket of wss.clients)if(key(topic,socket.subject)===key(topic,entry.subject) && socket.subscriptions?.has(key(topic,entry.subject)) && valid(socket)){entry.touched=clock();deliver(socket,event);}
      });
      await entry.queue;
    }
  }
  async function subscribe(socket,msg) {
    const topic=String(msg.topic || '');
    if(!authorize(socket.subject,topic))throw Error('无权订阅该频道');
    if(socket.subscriptions.size>=16 && !socket.subscriptions.has(key(topic,socket.subject)))throw Error('订阅数量超过上限');
    const entry=stream(topic,socket.subject),after=Number(msg.after);
    socket.subscriptions.add(key(topic,socket.subject));
    entry.queue=entry.queue.catch(()=>{}).then(async()=>{
    if(!permitted(entry)){retire(entry);return;}
    if(msg.boot===boot && Number.isSafeInteger(after) && after>=0 && after<=entry.seq && after>=(entry.events[0]?.seq || entry.seq+1)-1) {
      for(const event of entry.events)if(event.seq>after)deliver(socket,event);
      deliver(socket,{type:'subscribed',boot,topic,seq:entry.seq});
    }else {
      // Every client at a given sequence must receive the same delta baseline.
      // Reading again here would silently replace it for already connected tabs.
      if(entry.previous==null){const initial=await read(socket.subject,topic,{});if(!permitted(entry)){retire(entry);return;}entry.previous=JSON.parse(JSON.stringify(initial));}
      deliver(socket,packet(entry,entry.previous,'snapshot'));
    }
    });
    await entry.queue;
  }
  server.on('upgrade',(request,socket,head)=>{
    if(new URL(request.url,'http://localhost').pathname!=='/api/realtime'){socket.destroy();return;}
    if(request.headers.origin){
      const allowed=String(process.env.AFF_WS_ORIGINS || '').split(',').filter(Boolean);
      let origin;try{origin=new URL(request.headers.origin);}catch{socket.destroy();return;}
      if(origin.host!==request.headers.host && !allowed.includes(origin.origin)){socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');socket.destroy();return;}
    }
    wss.handleUpgrade(request,socket,head,ws=>wss.emit('connection',ws,request));
  });
  wss.on('connection',socket=>{
    socket.subscriptions=new Set();socket.authenticated=false;socket.alive=true;socket.processing=Promise.resolve();
    const timeout=setTimeout(()=>{if(!socket.authenticated)socket.close(4001,'authentication required');},5000);timeout.unref();
    socket.on('pong',()=>socket.alive=true);socket.on('error',()=>{});socket.on('close',()=>clearTimeout(timeout));
    socket.on('message',raw=>{
      let msg;
      socket.processing=socket.processing.then(async()=>{
        try{msg=JSON.parse(raw.toString());}catch{throw Error('无效JSON');}
        if(!msg || typeof msg!=='object' || Array.isArray(msg))throw Error('无效事件');
        if(!socket.authenticated){
          if(msg.type!=='auth')throw Error('请先认证');
          const token=String(msg.token || ''),subject=token?authenticate(token):null;
          if(token && !subject){socket.close(4001,'invalid session');return;}
          socket.subject=subject;socket.token=token;socket.authenticated=true;clearTimeout(timeout);
          deliver(socket,{type:'ready',boot,playerId:subject?.playerId || null});return;
        }
        if(!valid(socket))return;
        if(msg.type==='subscribe')await subscribe(socket,msg);
        else if(msg.type==='unsubscribe')socket.subscriptions.delete(key(String(msg.topic || ''),socket.subject));
        else if(msg.type==='ping')deliver(socket,{type:'pong',time:clock()});
        else if(msg.type==='command') {
          if(!socket.subject)throw Error('登录后才能执行操作');
          const data=await execute(socket.subject,msg);
          deliver(socket,{type:'result',requestId:msg.requestId,data});
        }else throw Error('未知事件类型');
      }).catch(error=>deliver(socket,{type:'error',requestId:msg?.type==='command'?msg.requestId:undefined,topic:msg?.topic,error:error.message}));
    });
  });
  const heartbeat=setInterval(()=>{
    for(const socket of wss.clients){if(!socket.alive || !valid(socket)){socket.terminate();continue;}socket.alive=false;socket.ping();}
    for(const [id,entry] of streams)if(clock()-entry.touched>30*60000 && ![...wss.clients].some(socket=>socket.subscriptions?.has(id)))streams.delete(id);
  },15000);heartbeat.unref();
  function close(){closed=true;clearInterval(heartbeat);for(const socket of wss.clients)socket.terminate();wss.close();}
  server.on('close',close);
  return {publish,close,subjects(topic){const ids=new Map();for(const socket of wss.clients)if(socket.authenticated && socket.subject && socket.subscriptions?.has(key(topic,socket.subject)) && valid(socket))ids.set(socket.subject.playerId,socket.subject);return [...ids.values()];},revoke(token){for(const socket of wss.clients)if(socket.token===token)socket.close(4001,'session revoked');},boot,wss};
}
module.exports={createRealtime};
