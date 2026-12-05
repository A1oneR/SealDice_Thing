'use strict';
const fs=require('node:fs'),path=require('node:path');
const output=path.join(__dirname,'../tmp/老虎机动图与传输-20261010');fs.mkdirSync(output,{recursive:true});
const {renderView,renderSlotGif,normalizeView}=require('../renderer/server'),{createWebRenderDelivery}=require('../renderer/web_render_delivery'),{createCanvas,loadImage}=require('../renderer/node_modules/@napi-rs/canvas');
async function main(){const view=JSON.parse(fs.readFileSync(path.join(output,'slot-view.json'),'utf8')),staticView={...view,slotScene:{...view.slotScene,static:true}},pipeline=createWebRenderDelivery({renderView,renderSlotGif,normalizeView,createCanvas,loadImage});
 const start=performance.now(),png=await renderView(staticView),pngMs=performance.now()-start;
 const gifStart=performance.now(),qq=renderSlotGif(normalizeView(view).slotScene),gifMs=performance.now()-gifStart;
 const web=await pipeline.get(view),still=await pipeline.get(staticView),hit=await pipeline.get(view);
 fs.writeFileSync(path.join(output,'native-final.png'),png);fs.writeFileSync(path.join(output,'native-slot.gif'),qq);fs.writeFileSync(path.join(output,'web-slot.gif'),web.buffer);fs.writeFileSync(path.join(output,'web-static.webp'),still.buffer);
 const oldGifTransfer=qq.length+Buffer.byteLength(qq.toString('base64')),oldStaticTransfer=png.length+Buffer.byteLength(png.toString('base64'));
 const report={resolution:[1200,900],nativeGifBytes:qq.length,webGifBytes:web.buffer.length,oldGifTransferBytes:oldGifTransfer,gifTransferReduction:1-web.buffer.length/oldGifTransfer,nativePngBytes:png.length,webStaticBytes:still.buffer.length,staticMime:still.mime,oldStaticTransferBytes:oldStaticTransfer,staticTransferReduction:1-still.buffer.length/oldStaticTransfer,nativeGifMs:Math.round(gifMs),webGifMs:Math.round(web.renderMs),nativePngMs:Math.round(pngMs),webStaticMs:Math.round(still.renderMs),repeatRequest:hit.cache};fs.writeFileSync(path.join(output,'benchmark.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
main().catch(e=>{console.error(e);process.exitCode=1;});
