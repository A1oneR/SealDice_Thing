'use strict';
(() => {
  let socket=null,token=null,generation=0,retry=null,attempt=0,boot=null,chain=Promise.resolve();
  const listeners=new Map(),cursors=new Map(),active=new Set(),pending=new Map(),snapshots=new Map(),versions=new Map();
  function applyDelta(base,patch){
    let value=structuredClone(base);
    for(const path of patch.remove || []){if(path.some(k=>['__proto__','constructor','prototype'].includes(k)))throw Error('无效更新路径');let node=value;for(const name of path.slice(0,-1))node=node?.[name];if(node)delete node[path.at(-1)];}
    for(const edit of patch.set || []){if(edit.path.some(k=>['__proto__','constructor','prototype'].includes(k)))throw Error('无效更新路径');if(!edit.path.length){value=edit.value;continue;}let node=value;for(const name of edit.path.slice(0,-1))node=node[name] ||= {};node[edit.path.at(-1)]=edit.value;}
    return value;
  }
  const status=value=>{const el=document.getElementById('sync-text');if(el)el.textContent=value;};
  function send(data){if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(data));}
  function subscribe(topic,fn){versions.set(topic,(versions.get(topic)||0)+1);listeners.set(topic,fn);if(socket?.readyState===WebSocket.OPEN)send({type:'subscribe',topic,boot,after:cursors.get(topic)});return ()=>unsubscribe(topic);}
  function unsubscribe(topic){versions.set(topic,(versions.get(topic)||0)+1);listeners.delete(topic);active.delete(topic);cursors.delete(topic);snapshots.delete(topic);send({type:'unsubscribe',topic});}
  function connect(nextToken){
    const next=nextToken || '';
    if(next===token && socket && [WebSocket.OPEN,WebSocket.CONNECTING].includes(socket.readyState))return;
    if(next!==token){cursors.clear();snapshots.clear();active.clear();boot=null;for(const topic of [...listeners.keys()])if(topic.startsWith('room:'))listeners.delete(topic);}
    token=next;const epoch=++generation;chain=Promise.resolve();clearTimeout(retry);socket?.close();active.clear();
    socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/api/realtime');
    socket.onopen=()=>{if(epoch===generation)send({type:'auth',token});};
    socket.onmessage=event=>{
      if(epoch!==generation)return;let packet;try{packet=JSON.parse(event.data);}catch{return;}
      if(packet.type==='ready'){attempt=0;if(boot!==packet.boot){boot=packet.boot;cursors.clear();snapshots.clear();}status('实时连接');for(const topic of listeners.keys())send({type:'subscribe',topic,boot,after:cursors.get(topic)});return;}
      if(packet.type==='result'){const job=pending.get(packet.requestId);if(job){pending.delete(packet.requestId);job.resolve(packet.data);}return;}
      if(packet.type==='subscribed'){active.add(packet.topic);return;}
      if(packet.type==='unsubscribed'){
        const listener=listeners.get(packet.topic);unsubscribe(packet.topic);
        if(listener)Promise.resolve(listener(null,{unsubscribed:true,reason:packet.reason,valid:()=>epoch===generation})).catch(error=>console.warn('[Realtime leave]',error.message));return;
      }
      if(packet.type==='error'){const job=pending.get(packet.requestId);if(job){pending.delete(packet.requestId);job.reject(Error(packet.error));}if(packet.topic)active.delete(packet.topic);console.warn('[Realtime]',packet.error);return;}
      if(!['snapshot','event'].includes(packet.type)||!listeners.has(packet.topic))return;
      active.add(packet.topic);
      const version=versions.get(packet.topic),valid=()=>epoch===generation&&versions.get(packet.topic)===version&&listeners.has(packet.topic);
      chain=chain.then(async()=>{
        if(!valid())return;
        if(packet.type==='event' && packet.seq<=(cursors.get(packet.topic) ?? -1))return;
        if(packet.delta && (!snapshots.has(packet.topic) || packet.seq!==cursors.get(packet.topic)+1)){active.delete(packet.topic);cursors.delete(packet.topic);snapshots.delete(packet.topic);send({type:'subscribe',topic:packet.topic});return;}
        const data=packet.delta?applyDelta(snapshots.get(packet.topic),packet.data):packet.data;
        const cached=structuredClone(data);
        await listeners.get(packet.topic)?.(data,{valid});
        if(valid()){cursors.set(packet.topic,packet.seq);snapshots.set(packet.topic,cached);}
      }).catch(error=>{console.warn('[Realtime apply]',error.message);if(valid()){active.delete(packet.topic);cursors.delete(packet.topic);snapshots.delete(packet.topic);send({type:'subscribe',topic:packet.topic});}});
    };
    socket.onclose=event=>{
      if(epoch!==generation)return;++generation;active.clear();status('断线，正在重连');
      for(const job of pending.values())job.reject(Error('连接中断；重试请保留同一操作凭据'));pending.clear();
      if(event.code===4001){++generation;active.clear();cursors.clear();snapshots.clear();for(const topic of [...listeners.keys()])if(topic.startsWith('room:'))listeners.delete(topic);status('登录已过期，请重新登录');window.dispatchEvent(new Event('estate-session-expired'));return;}
      retry=setTimeout(()=>connect(token),Math.min(10000,500*2**attempt++)+Math.random()*300);
    };
    socket.onerror=()=>{};
  }
  function command(domain,args,requestId){
    if(!active.has('estate'))return Promise.reject(Error('实时连接暂不可用'));
    if(pending.has(requestId))return Promise.reject(Error('该操作正在确认，请等待结果'));
    return new Promise((resolve,reject)=>{const timeout=setTimeout(()=>{pending.delete(requestId);reject(Error('操作结果未确认；重试请保留同一操作凭据'));},8000);pending.set(requestId,{resolve:data=>{clearTimeout(timeout);resolve(data);},reject:error=>{clearTimeout(timeout);reject(error);}});send({type:'command',domain,args,requestId});});
  }
  window.estateRealtime={connect,subscribe,unsubscribe,command,connected:topic=>active.has(topic),close(){++generation;clearTimeout(retry);socket?.close();socket=null;token=null;active.clear();cursors.clear();snapshots.clear();for(const job of pending.values())job.reject(Error('已退出登录'));pending.clear();for(const topic of [...listeners.keys()])if(topic.startsWith('room:'))listeners.delete(topic);}};
})();
