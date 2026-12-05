'use strict';
const crypto=require('node:crypto');
// Web-only delivery; the QQ renderer's JSON/base64 contract remains unchanged.
function createWebRenderDelivery({renderView,renderSlotGif,normalizeView,createCanvas,loadImage,clock=Date.now,maxBytes=32*1024*1024,ttl=600000,maxEntries=48}){
  const cache=new Map(),pending=new Map();let bytes=0;
  function remove(key){const value=cache.get(key);if(value){bytes-=value.buffer.length;cache.delete(key);}}
  function prune(){for(const [key,value] of cache)if(value.expiresAt<=clock())remove(key);while(bytes>maxBytes||cache.size>maxEntries)remove(cache.keys().next().value);}
  async function get(raw){
    const view=normalizeView(raw),key=crypto.createHash('sha256').update(JSON.stringify(view)).digest('hex');prune();
    if(cache.has(key)){const value=cache.get(key);cache.delete(key);cache.set(key,value);return {...value,cache:'HIT'};}
    if(pending.has(key))return {...await pending.get(key),cache:'JOIN'};
    const job=(async()=>{await Promise.resolve();const start=performance.now();let buffer,mime,sourceBytes;
      if(view.slotScene&&!view.slotScene.static){buffer=renderSlotGif(view.slotScene,{web:true});mime='image/gif';}
      else {
        const rendered=await renderView(view);buffer=Buffer.isBuffer(rendered)?rendered:rendered.buffer;mime=Buffer.isBuffer(rendered)?'image/png':rendered.mime;
        sourceBytes=buffer.length;
        if(mime==='image/png'){
          try{const image=await loadImage(buffer),canvas=createCanvas(image.width,image.height);canvas.getContext('2d').drawImage(image,0,0);
            const smaller=typeof canvas.encode==='function'?await canvas.encode('webp',90):canvas.toBuffer('image/webp',90);
            if(smaller.length<buffer.length){buffer=smaller;mime='image/webp';}
          }catch(_){/* Older canvas installations retain the valid PNG. */}
        }
      }
      const value={buffer,mime,sourceBytes,renderMs:performance.now()-start,expiresAt:clock()+ttl};
      if(buffer.length<=maxBytes){cache.set(key,value);bytes+=buffer.length;prune();}return value;
    })();pending.set(key,job);
    try{return {...await job,cache:'MISS'};}finally{pending.delete(key);}
  }
  return {get,stats:()=>({entries:cache.size,bytes,pending:pending.size})};
}
module.exports={createWebRenderDelivery};
