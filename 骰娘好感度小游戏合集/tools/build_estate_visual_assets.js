'use strict';
// Reuse the image renderer's icon definitions and bundled font for consistent
// PNG artwork in browsers, including machines with older system emoji fonts.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'../renderer');
const {createCanvas,GlobalFonts}=require('../renderer/node_modules/@napi-rs/canvas');
GlobalFonts.registerFromPath(path.join(root,'assets/fonts/seguiemj.ttf'),'EstateEmoji');
const source=fs.readFileSync(path.join(root,'server.js'),'utf8');
const icons={empty:'🌱',pen:'🌿',land:'🗺️',locked:'🔒',warehouse:'📦',industry:'⚙️'};
for(const [name,prefix] of [['CROP_ICONS','crop'],['ANIMAL_ICONS','animal'],['BUILDING_ICONS','building']]) {
  const block=source.match(new RegExp('const '+name+' = (\\{[\\s\\S]*?\\});'));
  if(!block)throw Error('Missing renderer icons: '+name);
  for(const [id,emoji] of Object.entries(vm.runInNewContext('('+block[1]+')')))icons[prefix+'-'+id]=emoji;
}
for(const [id,emoji] of Object.entries({cooler:'🧊',fridge:'❄️',permit:'📜',chip:'🛡️',robot:'🤖',fertilizer:'🌱',nutrient:'🧪',feed:'🌾',twins:'🎭',cloak:'🥷',oracle:'📡',bulk:'🎟️',rent:'📽️',climate:'🌤️',rebate:'🧬',gloves:'🦾',escape:'🚀'}))icons['equipment-'+id]=emoji;
const size=96,cols=8,rows=Math.ceil(Object.keys(icons).length/cols),canvas=createCanvas(cols*size,rows*size),ctx=canvas.getContext('2d');
ctx.font='64px EstateEmoji';ctx.textAlign='center';ctx.textBaseline='middle';
let css='\n/* Generated estate icon positions; run tools/build_estate_visual_assets.js. */\n';
Object.entries(icons).forEach(([key,emoji],i)=>{
  const x=i%cols,y=Math.floor(i/cols);ctx.fillText(emoji,x*size+48,y*size+48);
  css+=`.estate-art[data-icon="${key}"]{background-position:${-x*64}px ${-y*64}px}\n`;
});
fs.writeFileSync(path.join(root,'assets/estate-icons.png'),canvas.toBuffer('image/png'));
const stylesheet=path.join(root,'estate_visual.css');
fs.writeFileSync(stylesheet,fs.readFileSync(stylesheet,'utf8').split('\n/* Generated estate icon positions;')[0]+css);
console.log(JSON.stringify({icons:Object.keys(icons).length,width:canvas.width,height:canvas.height}));
