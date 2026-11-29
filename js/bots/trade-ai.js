"use strict";

/* ---------- Autonomous AI Trading ---------- */
function findBotTradeTarget(bot,human){
  if(!bot||!human)return null;
  const ownedByHuman=TILES.filter(t=>t.owner===human.id&&isTradable(t));
  let best=null,bestScore=0;
  ownedByHuman.forEach(t=>{
    const value=botPropertyValue(bot,t);
    const missing=groupMissingFor(bot.id,t);
    let score=value;
    if(missing===1)score*=1.15;
    if(t.type==="station"&&TILES.filter(x=>x.type==="station"&&x.owner===bot.id).length>=1)score*=1.1;
    if(score>bestScore){bestScore=score;best={tile:t,value,missing};}
  });
  return best;
}
function findBotTradeGive(bot,human,target){
  const candidates=TILES.filter(t=>t.owner===bot.id&&isTradable(t))
    .filter(t=>t.id!==target.tile.id&&!t.mortgaged)
    .sort((a,b)=>{
      const av=botPropertyValue(bot,a),bv=botPropertyValue(bot,b);
      return av-bv;
    });
  return candidates.find(t=>groupMissingFor(bot.id,t)>1||t.type!=="prop")||candidates[0]||null;
}
function tradeCashAmount(bot,target,give){
  const targetValue=target.value, giveValue=give?botPropertyValue(bot,give):0;
  const gap=Math.max(0,targetValue-giveValue);
  return Math.min(bot.money,Math.max(50,Math.round(gap*.62/10)*10));
}
function applyBotTrade(bot,human,target,give,cash){
  if(!validTurn(bot)||state!==STATES.WAITING_FOR_ROLL||modalOpen)return false;
  if(target.tile.owner!==human.id|| (give&&give.owner!==bot.id) || bot.money<cash || !isTradable(target.tile) || (give&&!isTradable(give)))return false;
  bot.money-=cash;human.money+=cash;
  if(give)give.owner=human.id;
  target.tile.owner=bot.id;
  SFX.coin();renderPlayers();renderTokens();saveGame();
  toast(`🤝 ${playerLabel(bot)} ⇄ ${playerLabel(human)}`,"trade");
  log(`${playerLabel(bot)} trades for "${tileLabel(target.tile)}" with ${playerLabel(human)}.`);
  return true;
}
function continueBotAfterTrade(bot){
  if(!validTurn(bot)||state!==STATES.WAITING_FOR_ROLL||modalOpen)return;
  // Anna has a hard $300 reserve: below it she skips all buying/building work.
  if(!(bot.personality==="ANNA"&&bot.money<300)){
    botMaybeBuild(bot);
  }
  renderPlayers();renderTokens();
  if(bot.inJail){
    scheduleBotAction(bot,()=>{
      const fine=jailFineAmount();
      const unowned=TILES.filter(t=>["prop","station","util"].includes(t.type)&&t.owner==null).length;
      // Early on, every turn spent in Jail is a property missed, so get out.
      // Once the board is owned, Jail is the safest square and the bot stays.
      const wantsOut=unowned>=6;
      if(!bot.inJail){beginTurnRoll(bot,false);return;}
      if(wantsOut&&bot.getOutCards>0){useJailCard(bot);bot.inJail=false;bot.jailAttempts=0;log(`${playerLabel(bot)} uses a Get Out of Jail Free card.`);beginTurnRoll(bot,false);}
      else if(wantsOut&&bot.money>=fine+200){bot.money-=fine;addVacationCash(fine);bot.inJail=false;bot.jailAttempts=0;SFX.penalty();log(`${playerLabel(bot)} pays $${fine} and leaves Jail.`);showActionEvent("jailfee",bot,{titleEn:"JAIL FEE PAID",detailEn:`Paid $${fine} to leave Jail`,amount:-fine,icon:"🔓",tone:"red",duration:1450});renderPlayers();beginTurnRoll(bot,false);}
      else beginTurnRoll(bot,true);
    },350);
    return;
  }
  scheduleBotAction(bot,()=>beginTurnRoll(bot,false),350);
}
function maybeBotTrade(bot){
  if(!validTurn(bot)||state!==STATES.WAITING_FOR_ROLL||modalOpen)return false;
  const human=players.find(p=>p.human&&!p.bankrupt);
  if(!human)return false;
  const target=findBotTradeTarget(bot,human);
  if(!target)return false;
  const chance=target.missing===1 ? .35 : (bot.personality==="OLEG" ? .55 : .18);
  if(Math.random()>chance)return false;

  // Oleg can also complete a direct bot-to-bot trade without interrupting the player.
  // It runs before the offer to the human is priced, so that offer uses his real cash and properties.
  if(bot.personality==="OLEG"){
    const other=alive().find(p=>!p.human&&p.id!==bot.id&&TILES.some(t=>t.owner===p.id&&isTradable(t)&&groupMissingFor(bot.id,t)===1));
    if(other){
      const needed=TILES.find(t=>t.owner===other.id&&isTradable(t)&&groupMissingFor(bot.id,t)===1);
      const offerProp=findBotTradeGive(bot,other,{tile:needed,value:botPropertyValue(bot,needed),missing:1});
      const offerCash=Math.min(bot.money,Math.max(20,Math.round((botPropertyValue(bot,needed)-(offerProp?botPropertyValue(bot,offerProp):0))*.55/10)*10));
      // The other bot has to want the deal too: it never gives up a tile from a
      // group it is itself one short of, and it needs fair value in return.
      const otherGives=botPropertyValue(other,needed),otherGets=offerCash+(offerProp?botPropertyValue(other,offerProp):0);
      const otherAgrees=groupMissingFor(other.id,needed)>1&&otherGets>=otherGives*.9;
      if(otherAgrees&&needed&&needed.owner===other.id&&(!offerProp||offerProp.owner===bot.id)&&bot.money>=offerCash){
        bot.money-=offerCash;other.money+=offerCash;if(offerProp)offerProp.owner=other.id;needed.owner=bot.id;
        SFX.coin();log(`${playerLabel(bot)} made a trade with ${playerLabel(other)}.`);toast(`🤝 ${playerLabel(bot)} ⇄ ${playerLabel(other)}`,'trade');
      }
    }
  }

  const give=findBotTradeGive(bot,human,target);
  const cash=tradeCashAmount(bot,target,give);
  if(bot.money<cash&&(!give))return false;

  const title=`${playerLabel(bot)} offers a trade`;
  const en=lang==="en";
  // Same two-sided builder as every other offer screen. This one kept the old
  // markup, which is why the redesign looked like it had not happened at all.
  const root=openModal(tradeOfferHtml({
    avatar:"🤝",
    title:title,
    subtitle:"Review what you would send and receive",
    leftLabel:"You give",
    rightLabel:"You get",
    leftTiles:[target.tile],leftCash:0,
    rightTiles:give?[give]:[],rightCash:cash,
    balance:tradeOfferValue(give?[give]:[],cash)-tradeOfferValue([target.tile],0),
    actions:`<button class="btn no" id="aiTradeDecline">✕ ${"Decline"}</button><button class="btn yes" id="aiTradeAccept">✓ ${"Accept"}</button>`
  }),"ai-trade");
  if(!root)return false;
  const finish=(accepted)=>{
    if(!validTurn(bot)||state!==STATES.WAITING_FOR_ROLL)return;
    clearModal();
    if(accepted)applyBotTrade(bot,human,target,give,cash);
    continueBotAfterTrade(bot);
  };
  root.querySelector("#aiTradeAccept").onclick=()=>finish(true);
  root.querySelector("#aiTradeDecline").onclick=()=>finish(false);
  root.onclick=e=>{if(e.target===root)finish(false);};
  return true;
}

function beginBotTurn(p){
  if(!validTurn(p)||state!==STATES.WAITING_FOR_ROLL||modalOpen)return;
  if(maybeBotTrade(p))return; // The bot resumes only after the incoming modal is resolved.
  continueBotAfterTrade(p);
}

function rollDice(){
  const p=currentPlayer();
  if(!p||!p.human||p.bankrupt||modalOpen||state===STATES.GAME_OVER)return false;
  if(mp.active&&!mpIsLocalPlayer(p))return false;
  // Guests never run the engine locally: the host is the only authority and
  // would overwrite a local roll with its next state tick.
  if(mp.active&&!mp.host){
    if(state!==STATES.WAITING_FOR_ROLL)return false;
    ensureAudio();
    if(!mpProxyAction({type:"roll"}))return false;
    if(rollBtn)rollBtn.disabled=true;
    return true;
  }
  // Self-heal stale turn state instead of leaving the player permanently locked.
  if(state!==STATES.WAITING_FOR_ROLL){
    cancelFrames();
    if(state===STATES.ROLLING||state===STATES.TURN_END||state===STATES.MOVING)state=STATES.WAITING_FOR_ROLL;
  }
  if(state!==STATES.WAITING_FOR_ROLL)return false;
  ensureAudio();
  if(p.inJail){showJailModal(p);return true;}
  const override=Array.isArray(devDiceOverride)&&devDiceOverride.length===2?[...devDiceOverride]:null;
  if(override)devDiceOverride=null;
  const a=override?override[0]:1+Math.floor(Math.random()*6);
  const b=override?override[1]:1+Math.floor(Math.random()*6);
  setState(STATES.ROLLING);
  beginTurnRoll(p,false,a,b);
  return true;
}
function doTurn(){return rollDice();}
window.rollDice=rollDice;window.doTurn=doTurn;window.CapitalRoll=rollDice;
window.rollAndMove=(p,isJailRoll=false)=>{if(p&&players[turn]===p&&(!mp.active||(mp.host&&mpIsLocalPlayer(p)))&&!modalOpen&&state!==STATES.GAME_OVER){if(state!==STATES.WAITING_FOR_ROLL)state=STATES.WAITING_FOR_ROLL;beginTurnRoll(p,isJailRoll);}};
