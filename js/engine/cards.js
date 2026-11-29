"use strict";
/* ---------- Card decks: shuffled piles; a drawn card goes to the bottom ----------
   A "Get Out of Jail Free" card leaves its pile while a player holds it and
   returns to the bottom of that pile once it is used. */
const cardDecks={chance:[],chest:[]};
function shuffledCardIndices(kind){
  const cards=kind==="chance"?CHANCE_CARDS:CHEST_CARDS;
  const held=players.reduce((n,p)=>n+((p?.jailCardDecks||[]).filter(k=>k===kind).length),0);
  const idx=cards.map((c,i)=>i).filter(i=>cards[i].card!=="jail_free"||held===0);
  for(let i=idx.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[idx[i],idx[j]]=[idx[j],idx[i]];}
  return idx;
}
function resetCardDecks(){cardDecks.chance=shuffledCardIndices("chance");cardDecks.chest=shuffledCardIndices("chest");}
function drawFromDeck(kind){
  const cards=kind==="chance"?CHANCE_CARDS:CHEST_CARDS;
  if(!cardDecks[kind]?.length)cardDecks[kind]=shuffledCardIndices(kind);
  const i=cardDecks[kind].shift();
  const card={...cards[i],deck:kind,index:i};
  if(card.card!=="jail_free")cardDecks[kind].push(i);
  return card;
}
function useJailCard(p){
  if(!p||!(p.getOutCards>0))return false;
  p.getOutCards--;
  const kind=(p.jailCardDecks||[]).pop()||"chance";
  const cards=kind==="chance"?CHANCE_CARDS:CHEST_CARDS;
  const i=cards.findIndex(c=>c.card==="jail_free");
  if(i>=0&&!cardDecks[kind].includes(i))cardDecks[kind].push(i);
  return true;
}
function returnJailCards(p){while(p&&p.getOutCards>0)useJailCard(p);if(p)p.jailCardDecks=[];}
function buildingCounts(p){
  const own=TILES.filter(t=>t.type==="prop"&&t.owner===p?.id);
  return {houses:own.reduce((n,t)=>n+(t.hotel?0:(t.houses||0)),0),hotels:own.filter(t=>t.hotel).length};
}
function cardAmountHtml(card,p){
  const money=v=>`${v>0?"+":"−"}$${Math.abs(v)}`;
  if(card.m)return `<p class="capital-card-amount ${card.m>0?"pos":"neg"}"><strong>${money(card.m)}</strong></p>`;
  if(card.repairs){const {houses,hotels}=buildingCounts(p);const cost=houses*card.repairs[0]+hotels*card.repairs[1];return `<p class="capital-card-amount neg"><strong>${money(-cost)}</strong><small>${`${houses} houses · ${hotels} hotels`}</small></p>`;}
  const others=alive().filter(o=>o!==p).length;
  if(card.payEach)return `<p class="capital-card-amount neg"><strong>${money(-card.payEach*others)}</strong></p>`;
  if(card.collectEach)return `<p class="capital-card-amount pos"><strong>${money(card.collectEach*others)}</strong></p>`;
  return "";
}
function drawCard(p,t){
  const kind=t.type==="chance"?"chance":"chest";
  const card=drawFromDeck(kind);
  const deckName=kind==="chance"?T("chance"):T("chest");
  log(`${playerLabel(p)} draws a "${deckName}" card: ${cardLabel(card).replace(/\.$/,"")}.`);
  if(!p.human){playCardSfx();showActionEvent("card",p,{titleEn:kind==="chance"?"CHANCE":"COMMUNITY CHEST",detailEn:cardLabel(card),detailRu:cardLabel(card),icon:kind==="chance"?"❓":"📦",tone:"blue",duration:1400});applyCard(p,card);return;}
  if(mp.active&&mp.host&&p.human)mpPendingCard={playerId:p.id,card};
  const cardHtml=`<div class="modal-bg"><div class="modal capital-card-modal capital-card-${kind}"><div class="capital-card-kicker">${kind==="chance"?"❓":"📦"} ${escapeHtml(deckName)}</div><p class="capital-card-text">${escapeHtml(cardLabel(card))}</p>${cardAmountHtml(card,p)}<div class="modal-btns"><button class="btn yes" id="cardOk">${T("ok")}</button></div></div></div>`;
  const remoteTurn=mp.active&&mp.host&&!mpIsLocalPlayer(p);
  if(remoteTurn){
    // The card travels as a deck name plus index into the shared CHANCE /
    // CHEST tables, never as the host's rendered text. The guest looks the
    // card up locally, so its own language and escaping are used.
    authoritativeModalData={kind:"card",deck:kind,index:Number(card.index),playerId:p.id};
    modalRoot.innerHTML="";modalOpen=false;modalKind="card";updateBadge();mpPublishSnapshot(true);return;
  }
  authoritativeModalData=null;
  const bg=openModal(cardHtml,"card");
  if(!bg)return;bg.querySelector("#cardOk").onclick=()=>{clearModal();applyCard(p,card);};
  bg.querySelector("#cardOk").focus();
  bg.onclick=e=>{if(!remoteTurn&&e.target===bg){clearModal();applyCard(p,card);}};
}
// Movement cards: "advance to", "nearest airport" and "go back".
function moveByCard(p,card){
  if(card.moveBy){
    const fromPos=((Number(p.pos)||0)%40+40)%40;
    p.pos=((p.pos+card.moveBy)%40+40)%40;
    if(fromPos!==0&&p.pos===0)awardGoReward(p,true);
    renderTokens();renderPlayers();
    log(`${playerLabel(p)} landed on "${tileLabel(TILES[p.pos])}".`);
    onTileLand(p);
    return;
  }
  let target=card.moveTo;
  if(card.moveNearest){for(let s=1;s<=40;s++){const t=TILES[(p.pos+s)%40];if(t.type===card.moveNearest){target=t.id;break;}}}
  const steps=((Number(target)-p.pos)%40+40)%40;
  if(!steps){onTileLand(p);return;}
  animateMove(p,steps,()=>landPlayer(p));
}
function applyCard(p,card){
  if(card.jail){sendToJail(p);completeTileAction(p);return;}
  if(card.card==="jail_free"){playCardSfx();p.getOutCards=(p.getOutCards||0)+1;(p.jailCardDecks=p.jailCardDecks||[]).push(card.deck||"chance");SFX.coin();showActionEvent("jailcard",p,{titleEn:"JAIL FREE CARD",detailEn:"Saved for a future Jail exit",icon:"🎟",tone:"green",duration:1350});renderPlayers();completeTileAction(p);return;}
  if(card.moveTo!=null||card.moveNearest||card.moveBy){playCardSfx();moveByCard(p,card);return;}
  if(card.repairs){
    const {houses,hotels}=buildingCounts(p);const cost=houses*card.repairs[0]+hotels*card.repairs[1];
    if(cost>0){requirePayment(p,cost,null,cardLabel(card),settled=>{if(settled){SFX.penalty();log(`${playerLabel(p)} pays $${cost}.`);showActionEvent("cardmoney",p,{titleEn:"REPAIRS",detailEn:cardLabel(card),detailRu:cardLabel(card),amount:-cost,icon:"🛠",tone:"red",duration:1450});}renderPlayers();completeTileAction(p);});return;}
    renderPlayers();completeTileAction(p);return;
  }
  if(card.payEach||card.collectEach){
    const others=alive().filter(o=>o!==p);
    const before=p.money;
    const settleNext=i=>{
      if(i>=others.length){
        const delta=p.money-before;
        if(delta){const paying=!!card.payEach;log(paying?`${playerLabel(p)} pays $${Math.abs(delta)}.`:`${playerLabel(p)} receives $${delta}.`);showActionEvent("cardmoney",p,{titleEn:paying?"CARD PAYMENT":"CARD REWARD",detailEn:cardLabel(card),detailRu:cardLabel(card),amount:paying?-Math.abs(delta):delta,icon:"🃏",tone:paying?"red":"green",duration:1450});}
        renderPlayers();completeTileAction(p);return;
      }
      const other=others[i],amount=card.payEach||card.collectEach;
      const debtor=card.payEach?p:other,creditorId=card.payEach?other.id:p.id;
      requirePayment(debtor,amount,creditorId,cardLabel(card),()=>settleNext(i+1));
    };
    settleNext(0);return;
  }
  if(card.m<0){const cost=Math.abs(card.m);requirePayment(p,cost,null,cardLabel(card),settled=>{playCardSfx();if(settled){SFX.penalty();log(`${playerLabel(p)} pays $${cost}.`);showActionEvent("cardmoney",p,{titleEn:"CARD PAYMENT",detailEn:cardLabel(card),detailRu:cardLabel(card),amount:-cost,icon:"🃏",tone:"red",duration:1450});}renderPlayers();completeTileAction(p);});return;}
  if(card.m>0){playCardSfx();p.money+=card.m;SFX.coin();log(`${playerLabel(p)} receives $${card.m}.`);showActionEvent("cardmoney",p,{titleEn:"CARD REWARD",detailEn:cardLabel(card),detailRu:cardLabel(card),amount:card.m,icon:"🃏",tone:"green",duration:1450});renderPlayers();}
  checkBankrupt(p,null);completeTileAction(p);
}

/* Every action in this dialog ends in refresh(), which reopens the same dialog
   so the player sees the result. Two things made that a dead end.

   First, refresh() used to flip modalOpen by hand before calling back in. If
   openPropertyModal then returned early on its own guard - or threw anywhere
   in its body - the flag said "no dialog" while a dialog was still painted on
   screen, and its handlers were attached to nodes about to be discarded. The
   board underneath stayed unclickable, which is the "game froze" report. It now
   closes properly with clearModal() and reopens, so a failed reopen leaves no
   dialog at all rather than a convincing-looking dead one.

   Second, the body was a single unbroken expression chain with no try/catch,
   and this file swallows exceptions with empty catch blocks everywhere else,
   so a throw here was invisible. It now reports itself and closes. */
function openPropertyModal(tid){
  let bg=null;
  try{bg=openPropertyModalInner(tid);}catch(err){
    try{console.warn("CAPITAL property modal failed",err);}catch(_){}
    try{clearModal();}catch(_){}
    bg=null;
  }
  return bg;
}
function openPropertyModalInner(tid){
  if(!canManageTurn()||!players.length)return null;
  const tileId=Number(tid),t=TILES[tileId];if(!t||!["prop","station","util"].includes(t.type))return null;
  if(modalOpen){
    if(modalKind!=="property")return null;
    const openCard=modalRoot.querySelector(".capital-property-modal-bg[data-tile-id]");
    if(openCard&&Number(openCard.dataset.tileId)===tileId){clearModal();return null;}
    clearModal();
  }
  const owner=t.owner!=null?players[t.owner]:null,me=mp.active?mpLocalPlayer():(players.find(x=>x.human)||players[0]);
  const isProp=t.type==="prop", color=GROUP_UI[t.group]||"#6d7cff", glow=color+"55";
  const progress=isProp&&owner?propertyGroupProgress(t,owner.id):{owned:0,total:isProp?groupTiles(t).length:0,complete:false};
  const buildings=isProp?(t.hotel?("Hotel"):(t.houses?`${t.houses} ${(t.houses===1?"house":"houses")}`:("No buildings"))):"—";
  const currentRent=calcRent(t);
  const ownerName=owner?escapeHtml(playerLabel(owner)):("Available");
  const ownerColor=owner?.color||color;
  const groupBlock=isProp?`<div class="capital-monopoly-card"><div class="capital-monopoly-head"><span>${"GROUP OWNERSHIP"}</span><strong>${progress.owned} / ${progress.total}</strong></div><div class="capital-monopoly-track"><div class="capital-monopoly-fill" style="--property-color:${color};--property-glow:${glow};width:${progress.total?Math.round(progress.owned/progress.total*100):0}%"></div></div><div style="margin-top:7px;color:#7f8da0;font-size:10px">${progress.complete?("✓ Full group — monopoly rent unlocked"):("Collect every property in this color group to unlock building")}</div></div>${propertyRentLadderHtml(t)}`:"";
  let actions="",buildingActions="";
  const buildUpIcon=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5m-6 6 6-6 6 6"/></svg>`;
  const sellDownIcon=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14m-6-6 6 6 6-6"/></svg>`;
  const sellAllIcon=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/></svg>`;
  // In multiplayer, property management happens on your own turn (the host validates it too).
  const canManage=t.owner===me?.id&&!me?.bankrupt&&(mp.active?mpIsTurnLocal():currentPlayer()===me);
  if(canManage){
    if(isProp&&canBuildHouse(t)&&me.money>=HOUSE_COST[t.group])buildingActions+=`<button type="button" class="btn yes capital-build-control" id="mBuildHouse" title="Build house · $${HOUSE_COST[t.group]}" aria-label="Build house for $${HOUSE_COST[t.group]}">${buildUpIcon}</button>`;
    if(isProp&&canBuildHotel(t)&&me.money>=HOUSE_COST[t.group])buildingActions+=`<button type="button" class="btn yes capital-build-control" id="mBuildHotel" title="Build hotel · $${HOUSE_COST[t.group]}" aria-label="Build hotel for $${HOUSE_COST[t.group]}">${buildUpIcon}</button>`;
    if(isProp&&(t.houses>0||t.hotel)){
      buildingActions+=`<button type="button" class="btn no capital-build-control sell-one" id="mSellHouse" title="Sell one building · +$${HOUSE_COST[t.group]/2}" aria-label="Sell one building for $${HOUSE_COST[t.group]/2}">${sellDownIcon}</button>`;
      buildingActions+=`<button type="button" class="btn no capital-build-control sell-all" id="mSellAllBuildings" title="Sell all buildings on this city" aria-label="Sell all buildings on this city">${sellAllIcon}</button>`;
    }
    if(canMortgage(t))actions+=`<button class="btn no" id="mMortgage">🏦 ${T("mortgageBtn")} <span style="opacity:.7">+$${Math.round(t.price/2)}</span></button>`;
    if(["prop","station","util"].includes(t.type)&&t.mortgaged)actions+=`<button class="btn yes" id="mUnmortgage">🔓 ${T("unmortgage")} <span style="opacity:.7">-$${Math.round(t.price*.55)}</span></button>`;
  }
  if(canManage&&isProp&&!canBuildHouse(t)&&!canBuildHotel(t)&&!buildingActions&&!actions){
    const why=!hasMonopoly(t.owner,t.group)?("Complete the color group to build."):t.hotel?("Hotel already built."):(t.mortgaged||groupHasMortgage(t))?("Remove every mortgage in this group before building."):"";
    if(why)actions+=`<div style="grid-column:1/-1;padding:10px 12px;border-radius:11px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.06);color:#8491a3;font-size:11px;text-align:center">${escapeHtml(why)}</div>`;
  }
  if(!actions&&!buildingActions)actions=`<div style="grid-column:1/-1;padding:10px 12px;border-radius:11px;background:rgba(255,255,255,.035);border:1px solid rgba(255,255,255,.06);color:#8491a3;font-size:11px;text-align:center">${owner&&owner.id!==me?.id?("This property belongs to another player."):("No actions available right now.")}</div>`;
  const usesRichPropertyCard=["prop","station","util"].includes(t.type);
  const actionPlaceholder=actions.includes("No actions available right now.")||actions.includes("This property belongs to another player.");
  const propertyActions=actionPlaceholder?"":`${buildingActions?`<div class="capital-building-controls">${buildingActions}</div>`:""}${actions?`<div class="capital-property-other-actions">${actions}</div>`:""}`;
  const houseCost=isProp?(HOUSE_COST[t.group]||0):0;
  const houseIcon=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7M5 9v12h14V9M9 21v-7h6v7"/></svg>`;
  const hotelIcon=`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4h14v17M3 21h18M9 8h1m4 0h1M9 12h1m4 0h1M10 21v-4h4v4M10 2h4"/></svg>`;
  const propertySymbol=t.type==="station"||t.type==="util"?boardIconSvg(tileIconKey(t)):"";
  const ownerDetails=owner?`<div class="capital-property-owner"><span class="capital-property-owner-dot" style="background:${ownerColor}"></span>${ownerName}${t.mortgaged?` · 🔒 ${T("mortgage")}`:""}</div>`:"";
  const costsMarkup=isProp
    ? `<div class="capital-property-2d-costs"><div class="capital-property-2d-cost"><span>Price</span><strong>$${t.price||0}</strong></div><div class="capital-property-2d-cost" aria-label="House cost"><span>${houseIcon}</span><strong>$${houseCost}</strong></div><div class="capital-property-2d-cost" aria-label="Hotel cost"><span>${hotelIcon}</span><strong>$${houseCost}</strong></div></div>`
    : `<div class="capital-property-2d-costs capital-property-2d-costs-single"><div class="capital-property-2d-cost"><span>Price</span><strong>$${t.price||0}</strong></div></div>`;
  const propertyDialog=usesRichPropertyCard
    ? `<div class="modal-bg capital-property-modal-bg capital-property-modal-bg-2d" data-tile-id="${t.id}"><div class="modal capital-property-modal capital-property-modal-2d" role="dialog" aria-label="${escapeHtml(tileLabel(t))}" style="--property-color:${color};--property-glow:${glow}"><div class="capital-property-hero"><button type="button" class="capital-property-card-close" aria-label="Close property details">×</button>${propertySymbol?`<div class="capital-property-symbol" aria-hidden="true">${propertySymbol}</div>`:""}<div class="capital-property-2d-kicker"><i aria-hidden="true"></i>${escapeHtml(propertyGroupLabel(t))}</div><div class="capital-property-title">${escapeHtml(tileLabel(t))}</div>${ownerDetails}</div><div class="capital-property-body">${propertyRentTableHtml(t)}${costsMarkup}${propertyActions?`<div class="capital-property-actions">${propertyActions}</div>`:""}</div></div></div>`
    : `<div class="modal-bg capital-property-modal-bg" data-tile-id="${t.id}"><div class="modal capital-property-modal" style="--property-color:${color};--property-glow:${glow}"><div class="capital-property-hero"><div class="capital-property-kicker"><span class="capital-property-swatch" style="background:${color}"></span>${escapeHtml(propertyGroupLabel(t))}</div><div class="capital-property-title">${escapeHtml(tileLabel(t))}</div><div class="capital-property-price">$${t.price||0}</div><div class="capital-property-owner"><span class="capital-property-owner-dot" style="background:${ownerColor}"></span>${ownerName}${t.mortgaged?` · 🔒 ${T("mortgage")}`:""}</div></div><div class="capital-property-body"><div class="capital-property-stats"><div class="capital-property-stat"><span>${"Purchase"}</span><strong>$${t.price||0}</strong></div><div class="capital-property-stat"><span>${"Current rent"}</span><strong>$${currentRent}</strong></div><div class="capital-property-stat"><span>${"Buildings"}</span><strong>${escapeHtml(buildings)}</strong></div></div>${groupBlock}<div class="capital-property-actions">${actions}<button class="btn no" id="mClose" style="grid-column:1/-1">✕ ${T("close")}</button></div></div></div></div>`;
  const bg=openModal(propertyDialog,"property");
  if(!bg)return null;
  if(usesRichPropertyCard){
    positionPropertyCard(bg,t.id);
    const title=bg.querySelector(".capital-property-title"),flag=cityFlag(t.id);
    if(title&&flag){title.classList.add("has-city-flag");title.insertAdjacentHTML("afterbegin",`<span class="capital-property-city-flag" aria-label="${flag}">${flag}</span>`);}
  }
  if(usesRichPropertyCard){
    const closeCard=bg.querySelector(".capital-property-card-close");
    if(closeCard)closeCard.onclick=e=>{e.preventDefault();e.stopPropagation();clearModal();};
  }
  /* Reopen after an action so the player sees the result. clearModal() instead
     of a bare `modalOpen=false`: it drops the flag, the kind and the stale
     markup together, so the reopen cannot land on a dialog whose handlers are
     already gone. */
  const refresh=()=>{
    try{
      clearModal();
      openPropertyModal(tid);
      renderTokens();renderPlayers();saveGame();
      if(mp.active&&mp.host)mpPublishSnapshot(true);
    }catch(err){try{console.warn("CAPITAL property action refresh failed",err);}catch(_){}try{clearModal();}catch(_){}}
  };
  const close=bg.querySelector("#mClose");if(close)close.onclick=()=>clearModal();
  // Guests ask the host to perform the action; the result arrives in the next snapshot.
  if(mp.active&&!mp.host){
    const proxy=action=>()=>{mpProxyAction({type:"propertyAction",tileId:t.id,action});clearModal();};
    [["#mBuildHouse","buildHouse"],["#mBuildHotel","buildHotel"],["#mSellHouse","sellHouse"],["#mSellAllBuildings","sellAllBuildings"],["#mMortgage","mortgage"],["#mUnmortgage","unmortgage"]].forEach(([sel,action])=>{const b=bg.querySelector(sel);if(b)b.onclick=proxy(action);});
    bg.onclick=e=>{if(e.target===bg)clearModal();};
    return;
  }
  const bh=bg.querySelector("#mBuildHouse");if(bh)bh.onclick=()=>{if(me&&me.money>=HOUSE_COST[t.group]&&canBuildHouse(t)){me.money-=HOUSE_COST[t.group];t.houses=(t.houses||0)+1;playBuildSfx();log(`${playerLabel(me)} built a house on "${tileLabel(t)}".`);showActionEvent("house",me,{titleEn:"HOUSE BUILT",detailEn:tileLabel(t),detailRu:tileLabel(t),amount:-HOUSE_COST[t.group],icon:"🏠",tone:"gold",duration:1300});refresh();}};
  const bht=bg.querySelector("#mBuildHotel");if(bht)bht.onclick=()=>{if(me&&me.money>=HOUSE_COST[t.group]&&canBuildHotel(t)){me.money-=HOUSE_COST[t.group];t.houses=0;t.hotel=true;playBuildSfx();log(`${playerLabel(me)} built a hotel on "${tileLabel(t)}".`);showActionEvent("hotel",me,{titleEn:"HOTEL BUILT",detailEn:tileLabel(t),detailRu:tileLabel(t),amount:-HOUSE_COST[t.group],icon:"🏨",tone:"gold",duration:1350});refresh();}};
  const sh=bg.querySelector("#mSellHouse");if(sh)sh.onclick=()=>{if(!me)return;if(t.hotel){t.hotel=false;t.houses=4}else if(t.houses>0)t.houses--;else return;me.money+=HOUSE_COST[t.group]/2;playSellSfx();log(`${playerLabel(me)} sold buildings on "${tileLabel(t)}".`);showActionEvent("sellbuild",me,{titleEn:"BUILDING SOLD",detailEn:tileLabel(t),detailRu:tileLabel(t),amount:HOUSE_COST[t.group]/2,icon:"↩",tone:"green",duration:1300});refresh();};
  const sa=bg.querySelector("#mSellAllBuildings");if(sa)sa.onclick=()=>{if(!me||t.type!=="prop")return;let sold=0;while(t.hotel||t.houses>0){if(t.hotel){t.hotel=false;t.houses=4}else t.houses--;me.money+=HOUSE_COST[t.group]/2;sold++;}if(!sold)return;playSellSfx();log(`${playerLabel(me)} sold ${sold} buildings on "${tileLabel(t)}".`);showActionEvent("sellbuild",me,{titleEn:"BUILDINGS SOLD",detailEn:tileLabel(t),detailRu:tileLabel(t),amount:sold*(HOUSE_COST[t.group]/2),icon:"▤",tone:"green",duration:1350});refresh();};
  const mo=bg.querySelector("#mMortgage");if(mo)mo.onclick=()=>{if(!canMortgage(t))return;t.mortgaged=true;me.money+=Math.round(t.price/2);playMortgageSfx();log(`${playerLabel(me)} mortgaged "${tileLabel(t)}".`);showActionEvent("mortgage",me,{titleEn:"PROPERTY MORTGAGED",detailEn:tileLabel(t),detailRu:tileLabel(t),amount:Math.round(t.price/2),icon:"🏦",tone:"blue",duration:1350});refresh();};
  const um=bg.querySelector("#mUnmortgage");if(um)um.onclick=()=>{const cost=Math.round(t.price*.55);if(me&&me.money>=cost){me.money-=cost;t.mortgaged=false;playUnmortgageSfx();log(`${playerLabel(me)} unmortgaged "${tileLabel(t)}".`);showActionEvent("unmortgage",me,{titleEn:"MORTGAGE CLEARED",detailEn:tileLabel(t),detailRu:tileLabel(t),amount:-cost,icon:"🔓",tone:"blue",duration:1300});refresh();}};
  bg.onclick=e=>{if(e.target===bg)clearModal();};
  return bg;
}
