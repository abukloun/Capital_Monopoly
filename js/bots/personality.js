"use strict";

/* ---------- AI Personality Engine ---------- */
const BOT_PERSONALITIES = Object.freeze({
  ANNA:{id:"ANNA",en:"Anna · Investor",reserve:300},
  MARK:{id:"MARK",en:"Mark · Aggressor",reserve:0},
  IRINA:{id:"IRINA",en:"Irina · Strategist",reserve:80},
  OLEG:{id:"OLEG",en:"Oleg · Trader"},
  ELENA:{id:"ELENA",en:"Elena · Conservative",reserve:450},
  TIMUR:{id:"TIMUR",en:"Timur · Builder",reserve:40},
  SOFIA:{id:"SOFIA",en:"Sofia · Rail Strategist",reserve:120},
  VICTOR:{id:"VICTOR",en:"Victor · Deal Maker"}
});
function personalityForBot(id){
  return [null,"ANNA","MARK","IRINA","OLEG","ELENA","TIMUR","SOFIA","VICTOR"][id]||"MARK";
}
function botPersonality(p){
  return BOT_PERSONALITIES[p?.personality]||BOT_PERSONALITIES.MARK;
}
function personalityLabel(p){
  const x=botPersonality(p);return lang==="en"?x.en:x.ru;
}
function groupTiles(t){return t?.type==="prop"?TILES.filter(x=>x.type==="prop"&&x.group===t.group):[];}
function groupOwnedBy(pid,t){return groupTiles(t).filter(x=>x.owner===pid).length;}
function groupMissingFor(pid,t){const g=groupTiles(t);return g.length?g.length-groupOwnedBy(pid,t):0;}
function humanMonopolyThreat(t){
  if(!t||t.type!=="prop")return false;
  const g=groupTiles(t),human=players.find(p=>p.human&&!p.bankrupt);
  return !!human&&g.filter(x=>x.owner===human.id).length===g.length-1&&t.owner!==human.id;
}
function botPropertyValue(bot,t){
  if(!bot||!t)return 0;
  const base=t.price||200;
  if(t.type==="station"){
    const n=TILES.filter(x=>x.type==="station"&&x.owner===bot.id).length;
    return base*(n>=2?2.25:n>=1?1.65:1.25);
  }
  if(t.type==="util"){
    const n=TILES.filter(x=>x.type==="util"&&x.owner===bot.id).length;
    return base*(n?1.7:1.15);
  }
  if(t.type!=="prop")return base;
  const g=groupTiles(t),owned=groupOwnedBy(bot.id,t),missing=g.length-owned;
  let mult=1;
  if(missing===1)mult=2.5;              // closes the monopoly
  else if(missing===2)mult=2.05;        // one step from completion
  else if(owned>0)mult=1.45;
  else mult=1.05;
  if(humanMonopolyThreat(t))mult=Math.max(mult,2.05); // deny a human completion
  if(bot.personality==="ANNA")mult=Math.min(mult,2.05);
  if(bot.personality==="IRINA")mult=Math.min(2.5,Math.max(mult,1.35));
  if(bot.personality==="OLEG")mult=Math.min(2.2,Math.max(mult,1.15));
  if(bot.personality==="SOFIA"&&t.type==="station")mult=Math.min(2.5,Math.max(mult,1.9));
  if(bot.personality==="ELENA")mult=Math.min(mult,1.9);
  if(bot.personality==="TIMUR")mult=Math.min(2.5,Math.max(mult,1.2));
  if(bot.personality==="VICTOR")mult=Math.min(2.35,Math.max(mult,1.2));
  return base*mult;
}
function botCanAfford(bot,cost){
  return !!bot&&bot.money>=cost;
}
function botShouldBuy(bot,t){
  if(!bot||!t||t.owner!=null||!botCanAfford(bot,t.price))return false;
  const remaining=bot.money-t.price,value=botPropertyValue(bot,t);
  if(gameSettings.botDifficulty==="easy"&&remaining<150)return false;
  if(bot.personality==="ANNA")return remaining>=300;
  if(bot.personality==="MARK")return true;
  if(bot.personality==="IRINA")return value>=t.price*1.02||groupMissingFor(bot.id,t)<=2||t.type==="station";
  if(bot.personality==="OLEG")return value>=t.price*1.05&&(remaining>=100||groupOwnedBy(bot.id,t)>0);
  if(bot.personality==="ELENA")return remaining>=450&&value>=t.price;
  if(bot.personality==="TIMUR")return value>=t.price*.92;
  if(bot.personality==="SOFIA")return t.type==="station"||value>=t.price*1.05;
  if(bot.personality==="VICTOR")return value>=t.price*1.12&&remaining>=80;
  return value>=t.price;
}

function botBuildPlan(bot){
  if(!bot)return [];
  const props=TILES.filter(t=>t.type==="prop"&&t.owner===bot.id&&!t.mortgaged);
  const candidates=[];
  props.forEach(t=>{
    if(t.hotel?false:canBuildHotel(t)){candidates.push({t,cost:HOUSE_COST[t.group],kind:"hotel"});return;}
    if(canBuildHouse(t)){candidates.push({t,cost:HOUSE_COST[t.group],kind:"house"});}
  });
  candidates.sort((a,b)=>{
    const av=botPropertyValue(bot,a.t)/(a.cost||1),bv=botPropertyValue(bot,b.t)/(b.cost||1);
    return bv-av;
  });
  return candidates;
}
function botMaybeBuild(bot){
  if(!bot||bot.human||state!==STATES.WAITING_FOR_ROLL)return;
  const reserve=botPersonality(bot).reserve??0;
  let guard=0;
  while(guard++<8){
    const plan=botBuildPlan(bot);if(!plan.length)break;
    const choice=plan[0],cost=choice.cost||0;
    if(bot.money-cost<reserve)break;
    if(gameSettings.botDifficulty==="easy"&&bot.money-cost<reserve+200)break;
    if(bot.personality==="ANNA"||bot.personality==="ELENA"){
      const g=groupTiles(choice.t),minH=Math.min(...g.map(x=>x.houses||0));
      if((choice.t.houses||0)>minH)break;
    }
    if((bot.personality==="OLEG"||bot.personality==="VICTOR")&&bot.money-cost<150)break;
    bot.money-=cost;
    if(choice.kind==="hotel"){choice.t.hotel=true;choice.t.houses=0;playBuildSfx();log(`${playerLabel(bot)} built a hotel on "${tileLabel(choice.t)}".`);showActionEvent("hotel",bot,{titleEn:"HOTEL BUILT",detailEn:tileLabel(choice.t),detailRu:tileLabel(choice.t),amount:-cost,icon:"🏨",tone:"gold",duration:1350});toast(`🏨 ${playerLabel(bot)} → ${tileLabel(choice.t)}`,"gold");}
    else{choice.t.houses=(choice.t.houses||0)+1;playBuildSfx();log(`${playerLabel(bot)} built a house on "${tileLabel(choice.t)}".`);showActionEvent("house",bot,{titleEn:"HOUSE BUILT",detailEn:tileLabel(choice.t),detailRu:tileLabel(choice.t),amount:-cost,icon:"🏠",tone:"gold",duration:1300});toast(`🏠 ${playerLabel(bot)} → ${tileLabel(choice.t)}`,"good");}
    SFX.coin();
  }
}

function botBuyDecision(p,t){
  if(!p||!t||t.owner!=null||state!==STATES.TILE_ACTION)return false;
  if(botShouldBuy(p,t)){
    p.money-=t.price;t.owner=p.id;SFX.coin();
    log(`${playerLabel(p)} purchased "${tileLabel(t)}" for $${t.price}.`);toast(`🏡 ${playerLabel(p)}: ${tileLabel(t)}  $${t.price}`,'good');showPropertyAcquiredFx(p,t);
    renderPlayers();renderTokens();
    completeTileAction(p);
    return true;
  }
  // Refusal / insufficient cash resolves through the auction, unless the room
  // has auctions disabled - then the property simply stays with the bank.
  if(gameSettings.auctionOnDecline)finishBotAuction(t,p);else completeTileAction(p);
  return false;
}
