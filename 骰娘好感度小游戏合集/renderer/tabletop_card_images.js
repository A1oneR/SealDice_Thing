'use strict';
const {createRulesRuntime}=require('./source_rules_runtime');
const api=createRulesRuntime().api;
const alchemyFiles={SPIRIT:'spirit.png',WATER:'water.png',FIRE:'fire.png',EARTH:'earth.png',AIR:'air.png',CONSERVATION:'conservation.png',DARKSACRIFICE:'dark-sacrifice.png',SNATCH:'snatch.png',ORACLE:'oracle.png',TIMEMACHINE:'time-machine.png'};
// Public catalogue artwork only. This endpoint never reads a table or a hand.
function resolveCard(params){
 const game=params.get('game'),hidden=params.get('back')==='1';
 if(!['blackjack','fourKnife','dmd','love','alchemy','fishingCard','tomb','blackjackTrump'].includes(game))throw Error('未知牌面');
 if(hidden)return {game,card:{hidden:true},key:game+':back'};
 const number=(key,min,max)=>{const n=Number(params.get(key));if(!Number.isInteger(n)||n<min||n>max)throw Error('无效牌面点数');return n;};
 let card;
 if(game==='blackjack')card={value:number('value',1,11)};
 if(game==='fourKnife'){const rank=params.get('rank'),suit=params.get('suit');if(!['S','H','D','C'].includes(suit)||!['A','2','3','4','5','6','7','8','9','10','J','Q','K'].includes(rank))throw Error('无效扑克牌');card={rank,suit};}
 if(game==='dmd'){const suit=params.get('suit');if(!api.DMD_SUITS[suit])throw Error('无效花色');card={suit,value:number('value',2,7),name:api.DMD_SUITS[suit]};}
 if(game==='love'){const type=params.get('type');if(!api.LOVE_CARD_TYPES[type])throw Error('无效牌型');card={type,...api.LOVE_CARD_TYPES[type]};}
 if(game==='alchemy'){const attr=params.get('attr');if(!alchemyFiles[attr])throw Error('无效炼金牌');card={attr,type:api.ALCHEMY_ELEMENTS.includes(attr)?'ELEMENT':'MAGIC'};}
 if(game==='fishingCard'){const color=params.get('color'),rank=api.FISH_CARD_RANKS.find(c=>c[color]===params.get('name'));if(!['red','black'].includes(color)||!rank)throw Error('无效钓鱼牌');card={color,name:rank[color],point:color==='black'&&rank.black==='卒'?8:rank.point};}
 if(game==='tomb'){card=api.TOMB_TREASURES.find(t=>t.id===params.get('id')||t.name===params.get('name'));if(!card)throw Error('无效宝物');card={...card,slot:'宝'};}
 if(game==='blackjackTrump'){const name=params.get('name');card=api.TRUMPS[name]?{name,desc:api.TRUMPS[name][1]}:null;if(!card)throw Error('无效王牌');}
 return {game,card,key:game+':'+JSON.stringify(card)};
}
module.exports={resolveCard,alchemyFiles};
