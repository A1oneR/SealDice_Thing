'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createWebRenderDelivery}=require('../renderer/web_render_delivery'),{createCanvas,loadImage}=require('../renderer/node_modules/@napi-rs/canvas');
test('网页图像：相同在途请求合并、命中缓存不重绘、到期重新生成',async()=>{
  let release,count=0,now=0;const c=createCanvas(160,100);c.getContext('2d').fillRect(0,0,160,100);const png=c.toBuffer('image/png');
  const pipeline=createWebRenderDelivery({normalizeView:v=>v,createCanvas,loadImage,clock:()=>now,ttl:100,renderView:async()=>{count++;if(count===1)await new Promise(r=>release=r);return png;}});
  const first=pipeline.get({title:'same'}),second=pipeline.get({title:'same'});await Promise.resolve();assert.equal(count,1);release();const [a,b]=await Promise.all([first,second]);assert.equal(a.cache,'MISS');assert.equal(b.cache,'JOIN');assert.ok(a.buffer.equals(b.buffer));assert.equal((await pipeline.get({title:'same'})).cache,'HIT');assert.equal(count,1);now=101;await pipeline.get({title:'same'});assert.equal(count,2);assert.equal(pipeline.stats().pending,0);
});
test('网页图像：静态图压缩为WebP，缓存限制生效，失败后允许重试',async()=>{
  const c=createCanvas(300,200),ctx=c.getContext('2d');ctx.fillStyle='#123456';ctx.fillRect(0,0,300,200);const png=c.toBuffer('image/png');let failed=false;
  const pipeline=createWebRenderDelivery({normalizeView:v=>v,createCanvas,loadImage,maxEntries:1,renderView:async v=>{if(v.fail&&!failed){failed=true;throw Error('once');}return png;}});
  const compressed=await pipeline.get({title:'a'});assert.equal(compressed.mime,'image/webp');assert.ok(compressed.buffer.length<png.length);await pipeline.get({title:'b'});assert.equal(pipeline.stats().entries,1);await assert.rejects(pipeline.get({fail:true}),/once/);assert.equal(pipeline.stats().pending,0);assert.equal((await pipeline.get({fail:true})).cache,'MISS');
});
test('网页GIF差分保留12帧、原分辨率和一次播放；QQ仍保留原循环及300秒尾帧',()=>{
  const {renderSlotGif,normalizeSlotScene}=require('../renderer/server');const table=normalizeSlotScene({bet:20000,lineBet:1000,grid:Array.from({length:3},()=>['STATUE','POTION','EYE','REVOLVER','WILD']),winLines:[]});
  const web=renderSlotGif(table,{web:true}),qq=renderSlotGif(table);assert.equal(web.subarray(0,6).toString(),'GIF89a');assert.equal(web.readUInt16LE(6),1200);assert.equal(web.readUInt16LE(8),900);assert.equal(web.includes(Buffer.from('NETSCAPE2.0')),false);assert.equal(qq.includes(Buffer.from('NETSCAPE2.0')),true);
  const gce=b=>{const a=[];for(let i=0;i<b.length-8;i++)if(b[i]===0x21&&b[i+1]===0xf9&&b[i+2]===4)a.push({delay:b.readUInt16LE(i+4),dispose:(b[i+3]>>2)&7});return a;};assert.equal(gce(web).length,12);assert.ok(gce(web).every(f=>f.dispose===1));assert.equal(gce(qq).at(-1).delay,30000);assert.ok(web.length<qq.length*0.65);
});
test('实际HTTP网页接口直接返回二进制及缓存命中；旧QQ接口继续返回base64和图片链接',async t=>{
  const {server}=require('../renderer/server'),{createRulesRuntime}=require('../renderer/source_rules_runtime');await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));});const base='http://127.0.0.1:'+server.address().port,r=createRulesRuntime({webArcade:true,random:()=>0.5}),p=r.seedProfile({id:'binary-test',name:'图片接口测试员'}),view=(await r.estateCommand('slot',p,['20000'])).view;
  const post=route=>fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(view)});
  const first=await post('/api/render/web');assert.equal(first.headers.get('content-type'),'image/gif');assert.equal(first.headers.get('x-render-cache'),'MISS');const gif=Buffer.from(await first.arrayBuffer());assert.equal(gif.subarray(0,6).toString(),'GIF89a');const cached=await post('/api/render/web');assert.equal(cached.headers.get('x-render-cache'),'HIT');assert.ok(Buffer.from(await cached.arrayBuffer()).equals(gif));
  const old=await(await post('/api/render')).json();assert.equal(old.ok,true);assert.equal(old.mime,'image/gif');assert.ok(old.base64);const image=await fetch(base+old.url);assert.ok(Buffer.from(await image.arrayBuffer()).equals(Buffer.from(old.base64,'base64')));
  const card=await fetch(base+'/api/tabletop/card?game=fourKnife&suit=S&rank=A');assert.equal(card.headers.get('cache-control'),'public, max-age=86400');await card.arrayBuffer();
});
