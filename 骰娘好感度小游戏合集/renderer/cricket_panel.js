'use strict';

const path = require('node:path');

const WIDTH = 1080;
const INK = '#f1efe7';
const MUTED = '#a7bac4';
const fonts = '"Microsoft YaHei", "Noto Sans CJK SC", sans-serif';

function write(ctx, value, x, y, size, color=INK, bold=false) {
  ctx.font = (bold ? '700 ' : '') + size + 'px ' + fonts;
  ctx.fillStyle = color;
  ctx.fillText(value, x, y);
}

function lines(ctx, value, width, size) {
  ctx.font = size + 'px ' + fonts;
  const result = [];
  let current = '';
  const tokens=String(value||'').slice(0,220).match(/[A-Za-z0-9]+|./gu)||[];
  for (const token of tokens) {
    if (current && ctx.measureText(current+token).width>width) {
      if (/^[，。；：、！？）】]$/.test(token)&&current.length>1) {
        result.push(current.slice(0,-1).trim());
        current=current.slice(-1);
        current+=token;
        continue;
      }
      result.push(current.trim());
      current = '';
    }
    if (current||token!==' ') current+=token;
  }
  if (current) result.push(current);
  return result;
}

function writeLines(ctx, value, x, y, width, size, color=MUTED) {
  lines(ctx,value,width,size).forEach((line,index)=>write(ctx,line,x,y+index*(size+9),size,color));
}

function surface(ctx,x,y,width,height,fill,stroke) {
  ctx.beginPath();
  ctx.roundRect(x,y,width,height,18);
  ctx.fillStyle=fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle=stroke;
    ctx.lineWidth=2;
    ctx.stroke();
  }
}

function drawBanner(ctx, art, height, subtitle) {
  const glow=ctx.createLinearGradient(0,0,WIDTH,height);
  glow.addColorStop(0,'#131c2b');
  glow.addColorStop(1,'#244c4f');
  surface(ctx,28,26,WIDTH-56,height,glow,'#2a454f');
  ctx.save();
  ctx.clip();
  if (art) {
    const scale=Math.max((WIDTH-56)/art.width,height/art.height);
    const w=art.width*scale,h=art.height*scale;
    ctx.drawImage(art,(WIDTH-w)/2,26+(height-h)*.48,w,h);
  }
  const shade=ctx.createLinearGradient(28,0,WIDTH-28,0);
  shade.addColorStop(0,'#0d1623');
  shade.addColorStop(.38,'#0d1623e6');
  shade.addColorStop(.78,'#0d16234a');
  shade.addColorStop(1,'#0d162300');
  ctx.fillStyle=shade;
  ctx.fillRect(28,26,WIDTH-56,height);
  ctx.restore();
  const compact=height<=166;
  write(ctx,'赛博斗蛐蛐',66,compact?110:height===192?117:154,64,INK,true);
  write(ctx,subtitle,70,compact?157:height===192?164:206,30,'#c6dedb',true);
}

function drawLobby(ctx, scene) {
  surface(ctx,28,332,1024,118,'#142232','#31475a');
  write(ctx,scene.status?'本群赛事':'本群大厅',59,372,25,'#7ecbbd',true);
  writeLines(ctx,scene.status||'群成员均可开赛。每群同时一场比赛。',59,415,958,30,INK);
  for (const [index,card] of [
    {title:'单场竞猜',command:'.斗蛐蛐 单场 随机',detail:'游戏币押注 · 红蓝双方各随机 1–6 只',color:'#f8ad87'},
    {title:'多轮淘汰赛',command:'.斗蛐蛐 淘汰赛',detail:'一次入场 · 每轮全押 · 按排名分奖',color:'#9adbc8'}
  ].entries()) {
    const x=28+index*522;
    surface(ctx,x,475,502,190,'#172636','#344d60');
    write(ctx,card.title,x+30,526,36,card.color,true);
    write(ctx,card.command,x+30,575,30,INK,true);
    writeLines(ctx,card.detail,x+30,621,448,25);
  }
  write(ctx,'.斗蛐蛐 观战',58,730,27,INK,true);
  write(ctx,'.斗蛐蛐 名单',313,730,27,INK,true);
  write(ctx,'.斗蛐蛐 帮助',567,730,27,INK,true);
  write(ctx,'.斗蛐蛐 战绩',817,730,27,'#9adbc8',true);
}

function drawHelp(ctx) {
  const sections = [
    ['开赛', '.斗蛐蛐 单场 随机', '红蓝各随机 1–6 只，同种怪物只能在一方出场。'],
    ['押注', '.斗蛐蛐 支持 红 100', '可押至可用余额。每轮 60 秒，封盘前可改押或撤注。'],
    ['淘汰赛', '.斗蛐蛐 淘汰赛 100 6', '默认 100 币、最多 6 轮。每轮全押。前三轮可复活一次，2–3 人冠军独得奖池。'],
    ['观战与战报', '.斗蛐蛐 观战 / 战报', '网页实时显示战况。赛后可在群内查看 GIF 战报。']
  ];
  for (const [index,[title,command,detail]] of sections.entries()) {
    const x=28+index%2*522,y=249+Math.floor(index/2)*257;
    surface(ctx,x,y,502,229,'#172636','#344d60');
    write(ctx,title,x+30,y+51,36,'#8fdbcb',true);
    write(ctx,command,x+30,y+103,29,INK,true);
    writeLines(ctx,detail,x+30,y+149,448,26);
  }
  surface(ctx,28,771,1024,120,'#26303e','#4a515d');
  write(ctx,'超时决胜',58,814,29,'#f8ad87',true);
  writeLines(ctx,'双方持续损失生命，战斗伤害 ×1.5，直到分出胜负。',58,858,960,28,INK);
}

function drawStats(ctx,scene,art,height) {
  if (art) {
    const scale=Math.max(WIDTH/art.width,height/art.height);
    const w=art.width*scale,h=art.height*scale;
    ctx.drawImage(art,(WIDTH-w)/2,(height-h)/2,w,h);
  }
  const shade=ctx.createLinearGradient(0,0,WIDTH,height);
  shade.addColorStop(0,'#0d1623e8');
  shade.addColorStop(1,'#0d162399');
  ctx.fillStyle=shade;
  ctx.fillRect(0,0,WIDTH,height);
  const name=String(scene.name||'玩家').slice(0,28);
  const metrics=scene.metrics||{};
  write(ctx,'赛博斗蛐蛐 · 个人战绩',54,94,55,INK,true);
  write(ctx,name+' · 已结算竞猜 '+(metrics.plays||0)+' 场',58,146,27,'#c6dedb',true);
  const values=[
    ['胜场',metrics.wins||0,'#9adbc8'],['败场',metrics.losses||0,'#f8ad87'],
    ['最高连胜',metrics.maxWinStreak||0,'#59d499'],['最高连败',metrics.maxLossStreak||0,'#ff6b6b'],
    ['中奖率',metrics.hitRate||'—',INK],['最高押注赔率',metrics.maxOdds||'—',INK]
  ];
  for (const [i,[label,value,color]] of values.entries()) {
    const x=46+166*i;
    surface(ctx,x,177,158,114,'#132432e8','#385060');
    write(ctx,label,x+14,217,20,MUTED);
    ctx.font='700 36px '+fonts;
    ctx.fillStyle=color;
    ctx.fillText(String(value),x+14,268,130);
  }
  const net=Number(metrics.netCoins)||0;
  const resultTiles=[
    ['净赢游戏币',(net>0?'+':'')+net.toLocaleString('zh-CN'),net>0?'#59d499':net<0?'#ff6b6b':INK],
    ['红队 · 押注 / 胜利',(metrics.redBets||0)+' / '+(metrics.redWins||0),'#ff9d9d'],
    ['蓝队 · 押注 / 胜利',(metrics.blueBets||0)+' / '+(metrics.blueWins||0),'#87cfff']
  ];
  for (const [i,[label,value,color]] of resultTiles.entries()) {
    const x=46+333*i;
    surface(ctx,x,307,322,108,'#132432e8','#385060');
    write(ctx,label,x+18,345,24,MUTED);
    ctx.font='700 34px '+fonts;
    ctx.fillStyle=color;
    ctx.fillText(value,x+18,389,286);
  }
  write(ctx,'最高中奖赔率  '+(metrics.maxWinningOdds||'—'),57,457,27,'#c6dedb',true);
  if (metrics.detailsPartial||metrics.streakPartial) {
    const fields=[metrics.detailsPartial?'净赢与分队':null,metrics.streakPartial?'连胜与连败':null].filter(Boolean);
    write(ctx,fields.join('、')+'仅计可核对的记录',422,457,21,MUTED);
  }
  surface(ctx,46,480,988,274,'#132432e8','#385060');
  write(ctx,'最常押注的怪物',70,528,31,'#9adbc8',true);
  const favorites=Array.isArray(scene.favorites)?scene.favorites.slice(0,3):[];
  if (!favorites.length) write(ctx,'暂无已结算的怪物押注记录',72,609,28,MUTED);
  for (const [i,mob] of favorites.entries()) {
    const y=581+55*i;
    write(ctx,String(i+1).padStart(2,'0'),72,y,29,'#f8ad87',true);
    write(ctx,String(mob.name||'怪物').slice(0,22),143,y,30,INK,true);
    ctx.textAlign='right';
    write(ctx,String(mob.count)+' 次',1000,y,27,'#9adbc8',true);
    ctx.textAlign='left';
  }
}

// Replace this layout without changing the data contract of the round report.
function pill(ctx,x,y,w,h,fill,stroke,label,color,fontSize=17) {
  ctx.beginPath();
  ctx.roundRect(x,y,w,h,h/2);
  ctx.fillStyle=fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle=stroke;
    ctx.lineWidth=1.5;
    ctx.stroke();
  }
  ctx.font='700 '+fontSize+'px '+fonts;
  ctx.fillStyle=color;
  ctx.textAlign='center';
  ctx.fillText(String(label),x+w/2,y+h/2+fontSize*0.35,w-10);
  ctx.textAlign='left';
}

const ratingColors={
  red:['rgba(255,107,107,0.22)','#ff6b6b','#ffb4b4'],
  gray:['rgba(142,150,166,0.16)','#566275',MUTED],
  green:['rgba(89,212,153,0.18)','#59d499','#9cf0c8'],
  blue:['rgba(87,193,255,0.18)','#57c1ff','#bce6ff'],
  purple:['rgba(185,140,255,0.18)','#b98cff','#dfc7ff'],
  orange:['rgba(245,185,66,0.22)','#f5b942','#ffe09a']
};

function ratingPalette(rating) {
  if (rating==null) return ratingColors.gray;
  if (rating>=2.5) return ratingColors.orange;
  if (rating>=2) return ratingColors.purple;
  if (rating>=1.5) return ratingColors.blue;
  if (rating>=1) return ratingColors.green;
  if (rating<=0.6) return ratingColors.red;
  return ratingColors.gray;
}

function ratingLabel(rating) {
  return rating==null?'—':Number(rating).toFixed(2);
}

function ratingPill(ctx,x,y,w,h,rating,fontSize,prefix='') {
  const [fill,stroke,color]=ratingPalette(rating);
  pill(ctx,x,y,w,h,fill,stroke,prefix+ratingLabel(rating),color,fontSize);
}

function drawRoundReport(ctx,scene,art) {
  const report=scene.report||{};
  const units=Array.isArray(report.combat?.units)?report.combat.units.slice(0,12):[];
  const settlement=report.settlement||{};
  const sides=['red','blue'];
  const teamName={red:'红方',blue:'蓝方'};
  const winning=report.winner;
  const currency=settlement.unit==='chips'?'筹码':'游戏币';
  const duration=report.combat?.durationMs!=null?(report.combat.durationMs/1000).toFixed(1)+'秒 · ':'';
  drawBanner(ctx,art,192,'第 '+report.index+' 回合 · '+(report.arena?.name||'赛场')+' · '+duration+(teamName[winning]||'—')+'胜');

  const mvp=[...units].sort((a,b)=>(Number(b.rating)||0)-(Number(a.rating)||0))[0];
  if (mvp) {
    surface(ctx,664,46,368,148,'#101d2de6','#3d5d72');
    write(ctx,'本局 MVP',688,82,20,'#f5b942',true);
    ratingPill(ctx,918,60,94,30,mvp.rating,16,(teamName[mvp.side]||'')+' ');
    ctx.font='700 28px '+fonts;
    ctx.fillStyle=INK;
    ctx.fillText(String(mvp.name||'未知').slice(0,14),688,124,324);
    write(ctx,'伤害 '+mvp.damage+' · KDA '+(mvp.kda==null?'—':Number(mvp.kda).toFixed(2)),688,162,21,'#c6dedb');
  }

  const maxDmg=Math.max(1,...units.map(u=>Number(u.damage)||0));
  const tableTop=230;
  const tableHeight=52+Math.max(1,units.length)*34+10;
  surface(ctx,28,tableTop,WIDTH-56,tableHeight,'#122030ee','#2b4254');

  let y=tableTop+35;
  const cell=(value,x,fontSize=21,color=INK,maxW=180)=>{
    ctx.font=fontSize+'px '+fonts;
    ctx.fillStyle=color;
    ctx.fillText(String(value),x,y,maxW);
  };
  for (const [title,x] of [['参战单位',48],['K / D / A',425],['有效伤害',548],['存活',685],['残局',805],['Rating',936]]) {
    cell(title,x,21,'#8fdbcb',150);
  }
  for (const [idx,row] of units.entries()) {
    y+=34;
    if (idx%2===1) {
      ctx.fillStyle='rgba(255,255,255,0.03)';
      ctx.fillRect(38,y-22,WIDTH-76,30);
    }
    const isRed=row.side==='red';
    pill(ctx,46,y-19,44,24,isRed?'rgba(255,107,107,0.2)':'rgba(87,193,255,0.2)',
      isRed?'#ff6b6b':'#57c1ff',teamName[row.side],isRed?'#ffb4b4':'#bce6ff',15);
    cell(row.name,98,21,INK,318);
    cell(row.kills+' / '+row.deaths+' / '+row.assists,425,21,row.deaths?'#cfd4de':'#9adbc8',115);
    const dmgVal=Number(row.damage)||0;
    ctx.fillStyle='rgba(248,173,135,0.18)';
    ctx.fillRect(548,y-17,Math.max(6,Math.round(98*(dmgVal/maxDmg))),20);
    cell(dmgVal,552,20,'#f8ad87',100);
    cell((row.survivalMs/1000).toFixed(1)+'秒',685,20,MUTED,105);
    cell(row.clutchOpponents?'1v'+row.clutchOpponents+(row.clutchWon?' 胜':' 负'):'—',805,20,row.clutchWon?'#f5b942':MUTED,115);
    ratingPill(ctx,934,y-20,86,25,row.rating,16);
  }

  const settleTop=tableTop+tableHeight+18;
  write(ctx,'竞猜结算 · '+currency,42,settleTop+26,24,'#9adbc8',true);
  const cardTop=settleTop+38;
  const maxRows=Math.max(settlement.red?.length||0,settlement.blue?.length||0,1);
  const cardHeight=52+Math.min(80,maxRows)*31+12;
  for (const [i,side] of sides.entries()) {
    const x=28+520*i;
    const isWin=side===winning;
    const accent=side==='red'?'#ff6b6b':'#57c1ff';
    surface(ctx,x,cardTop,504,cardHeight,'#122030ee',isWin?accent:'#2b4254');
    const rows=Array.isArray(settlement[side])?settlement[side].slice(0,80):[];
    y=cardTop+34;
    write(ctx,teamName[side]+(isWin?' · 胜方':' · 败方'),x+20,y,23,isWin?accent:INK,true);
    pill(ctx,x+404,y-21,82,26,'rgba(255,255,255,0.06)',null,rows.length+' 人',MUTED,16);
    if (!rows.length) {y+=34;write(ctx,'无人下注',x+20,y,20,MUTED);}
    for (const row of rows) {
      y+=31;
      const display=isWin?'返 '+row.payout+' · 净赢 '+(row.payout-row.stake):row.revived?' · 已复活':'';
      const line=row.name+' · 押 '+row.stake+(display?' · '+display:'');
      ctx.font='20px '+fonts;
      ctx.fillStyle=isWin?'#c6dedb':MUTED;
      ctx.fillText(line,x+20,y,464);
    }
  }
}

function drawMonsterStats(ctx,scene,art,height) {
  drawBanner(ctx,art,166,'全服怪物战斗统计 · TOP 10 战力总榜');
  const stats=scene.stats||{};
  const monsters=Array.isArray(stats.monsters)?stats.monsters:[];
  const played=monsters.filter(m=>m.appearances>0).sort((a,b)=>(b.rating||0)-(a.rating||0)||b.appearances-a.appearances);
  const kpis=[
    ['已统计回合',stats.rounds||0,'#9adbc8'],
    ['累计出场人次',stats.appearances||0,INK],
    ['活跃怪物种类',played.length+' / '+monsters.length,'#f5b942'],
    ['全服均 Rating',ratingLabel(stats.averageRating),ratingPalette(stats.averageRating)[2]]
  ];
  for (const [i,[label,val,color]] of kpis.entries()) {
    const x=28+i*260;
    surface(ctx,x,212,244,94,'#142232ee','#31475a');
    write(ctx,label,x+18,246,20,MUTED);
    write(ctx,String(val),x+18,288,33,color,true);
  }
  surface(ctx,28,324,WIDTH-56,height-352,'#122030ee','#2b4254');
  let y=366;
  for (const [title,x] of [['排名 / 怪物',48],['出场',382],['胜率',474],['KDA',590],['均伤',692],['最佳赛场',790],['Rating',948]]) {
    write(ctx,title,x,y,21,'#8fdbcb',true);
  }
  if (!played.length) {
    write(ctx,'暂无已结算战斗统计，完成一场赛博斗蛐蛐后自动入库！',48,430,24,MUTED);
    return;
  }
  for (const [idx,mob] of played.slice(0,10).entries()) {
    y+=52;
    if (idx%2===1) {
      ctx.fillStyle='rgba(255,255,255,0.03)';
      ctx.fillRect(38,y-30,WIDTH-76,44);
    }
    const wr=mob.appearances?((mob.wins/mob.appearances)*100).toFixed(1)+'%':'—';
    const rankColor=idx===0?'#f5b942':idx===1?'#dfe6f0':idx===2?'#f8ad87':MUTED;
    write(ctx,'#'+(idx+1),48,y,22,rankColor,true);
    ctx.font='700 22px '+fonts;
    ctx.fillStyle=INK;
    ctx.fillText(String(mob.name||'未知').slice(0,14),102,y,268);
    write(ctx,mob.appearances+'场',382,y,21,MUTED);
    write(ctx,wr,474,y,21,'#9adbc8',true);
    write(ctx,mob.kda!=null?Number(mob.kda).toFixed(2):'—',590,y,21,INK);
    write(ctx,mob.avgDamage!=null?mob.avgDamage:'—',692,y,21,'#f8ad87');
    ctx.font='19px '+fonts;
    ctx.fillStyle=MUTED;
    ctx.fillText(mob.bestMap?mob.bestMap.name.slice(0,7):'—',790,y,148);
    ratingPill(ctx,946,y-22,82,28,mob.rating,17);
  }
}

function drawFunBoards(ctx,scene,art,height) {
  const data=scene.boards||{};
  const summary=data.summary||{};
  const boards=Array.isArray(data.boards)?data.boards.slice(0,9):[];
  drawBanner(ctx,art,166,'跨维趣味排行榜 · 实战整活图鉴');
  write(ctx,'统计 '+ (summary.rounds||0)+' 局 · '+(summary.appearances||0)+' 次出场 · 活跃怪物 '+(summary.activeMonsters||0)+'/'+(summary.totalMonsters||0),
    70,214,22,'#9adbc8',true);
  const cols=3,cardW=328,cardH=258,gap=20,startX=28,startY=232;
  for (const [idx,board] of boards.entries()) {
    const col=idx%cols,row=Math.floor(idx/cols);
    const x=startX+col*(cardW+gap),y=startY+row*(cardH+18);
    surface(ctx,x,y,cardW,cardH,'#132232ee','#2e475c');
    ctx.font='700 22px '+fonts;
    ctx.fillStyle='#f5b942';
    ctx.fillText((board.badge||'')+' '+board.title,x+18,y+36,cardW-36);
    ctx.font='15px '+fonts;
    ctx.fillStyle=MUTED;
    ctx.fillText(String(board.tagline||'').slice(0,22),x+18,y+62,cardW-36);
    const items=(board.items||[]).slice(0,3);
    if (!items.length) {
      ctx.font='17px '+fonts;
      ctx.fillStyle='#728196';
      ctx.fillText(String(board.emptyText||'暂无上榜样本').slice(0,20),x+18,y+128,cardW-36);
    }
    for (const [j,item] of items.entries()) {
      const iy=y+100+j*52;
      const medalColor=j===0?'#f5b942':j===1?'#d7e0eb':'#e09a72';
      write(ctx,'#'+(j+1),x+18,iy,19,medalColor,true);
      ctx.font='700 19px '+fonts;
      ctx.fillStyle=INK;
      ctx.fillText(String(item.name||'').slice(0,11),x+56,iy,142);
      ctx.font='700 16px '+fonts;
      const hasRating=board.id==='rating-kings'&&item.score!=null;
      ctx.fillStyle=hasRating?ratingPalette(item.score)[2]:'#9adbc8';
      ctx.textAlign='right';
      ctx.fillText(hasRating?'Rating '+ratingLabel(item.score):String(item.primaryLabel||''),x+cardW-18,iy,120);
      ctx.textAlign='left';
      ctx.font='14px '+fonts;
      ctx.fillStyle=MUTED;
      ctx.fillText(String(item.secondaryLabel||'').slice(0,24),x+56,iy+20,cardW-74);
    }
  }
  const bb=data.bossBoard||{};
  const bossY=1072;
  surface(ctx,28,bossY,WIDTH-56,120,'#1b1b2bee','#d99b38');
  write(ctx,'👑 传奇 Boss 讨伐录（3% 突袭 1v10 · 独立统计，不计入常规榜单）',48,bossY+30,20,'#f5b942',true);
  write(ctx,'Boss 被击败总次数：'+(bb.defeated||0)+' 次',48,bossY+66,22,'#ff8c8c',true);
  write(ctx,'Boss 最高连胜次数：'+(bb.maxWinStreak||0)+' 连胜',48,bossY+98,22,'#9cf0c8',true);
  const topBosses=(bb.items||[]).slice(0,3);
  if (!topBosses.length) {
    write(ctx,'尚未触发传奇 Boss 挑战赛 · 使用 .斗蛐蛐 单场 boss 可直接挑战',430,bossY+82,18,MUTED);
  } else {
    for (const [i,item] of topBosses.entries()) {
      const bx=430+i*205;
      write(ctx,'#'+(i+1)+' '+String(item.name||'').slice(0,9),bx,bossY+64,18,'#ffe09a',true);
      write(ctx,item.primaryLabel+' · 败'+(item.defeated||0)+'次',bx,bossY+92,15,MUTED);
    }
  }
  const mapKings=Array.isArray(data.mapKings)?data.mapKings.slice(0,4):[];
  const barY=height-106;
  surface(ctx,28,barY,WIDTH-56,82,'#142232ee','#364f63');
  write(ctx,'九大跨维赛场霸主（地头蛇精选）',48,barY+30,20,'#8fdbcb',true);
  if (!mapKings.length) {
    write(ctx,'完成各赛场对局后自动解锁地图霸主榜单',48,barY+60,18,MUTED);
  } else {
    for (const [i,mk] of mapKings.entries()) {
      const mx=48+i*250;
      ctx.font='700 16px '+fonts;
      ctx.fillStyle='#f8ad87';
      ctx.fillText(String(mk.arenaName||'').slice(0,9)+': '+String(mk.monsterName||'').slice(0,8)+' ('+Math.round((mk.winRate||0)*100)+'%)',mx,barY+60,240);
    }
  }
}

async function renderCricketPanel(scene, {createCanvas,cachedImage}) {
  const help=scene.page==='help';
  const stats=scene.page==='stats';
  const report=scene.page==='round-report';
  const monsterStats=scene.page==='monster-stats';
  const funBoards=scene.page==='fun-boards';
  const reportHeight=434+Math.min(12,scene.report?.combat?.units?.length||0)*34+
    Math.min(80,Math.max(scene.report?.settlement?.red?.length||0,scene.report?.settlement?.blue?.length||0,1))*31;
  const height=report?reportHeight:funBoards?1324:monsterStats?934:stats?790:help?924:778;
  const canvas=createCanvas(WIDTH,height);
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#0c1520';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  let art;
  try {
    art=await cachedImage(path.join(__dirname,'assets','cricket-arena.webp'));
  } catch (_) {
    // Keep the same typography and layout on deployments without the optional banner.
  }
  if (report) drawRoundReport(ctx,scene,art);
  else if (funBoards) drawFunBoards(ctx,scene,art,canvas.height);
  else if (monsterStats) drawMonsterStats(ctx,scene,art,canvas.height);
  else if (stats) drawStats(ctx,scene,art,canvas.height);
  else {
    drawBanner(ctx,art,help?192:280,help?'玩法与指令':'跨维竞技大厅');
    if (help) drawHelp(ctx);
    else drawLobby(ctx,scene);
  }
  return canvas.toBuffer('image/png');
}

module.exports={renderCricketPanel};
