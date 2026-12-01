"use strict";

/* ---------- Actions / modals ---------- */
function clearModal(root=modalRoot){if(root)root.innerHTML="";if(root===modalRoot){authoritativeModalData=null;if(modalKind==="card")mpPendingCard=null;modalOpen=false;modalKind=null;updateBadge();}}
function openModal(html,kind,root=modalRoot){
  if(root===modalRoot&&modalOpen)return null;if(root===modalRoot)authoritativeModalData=null;root.innerHTML=html;if(root===modalRoot){modalOpen=true;modalKind=kind;updateBadge();}return root.querySelector(".modal-bg");
}
function positionPropertyCard(bg,tid){
  if(!bg)return;
  if(bg.classList.contains("capital-property-modal-bg-2d")){
    // This is a floating information card; never dim or blur the board behind it.
    bg.style.setProperty("background","transparent","important");
    bg.style.setProperty("backdrop-filter","none","important");
    bg.style.setProperty("-webkit-backdrop-filter","none","important");
  }
  const card=bg.querySelector(".capital-property-modal-2d");if(!card)return;
  const grid=gridPos(Number(tid)),isSide=(grid.c===1||grid.c===11)&&grid.r>1&&grid.r<11;
  card.classList.toggle("capital-property-side-card",isSide);
  const cr=card.getBoundingClientRect();
  // On a phone there is no room beside a tile: centre the card on screen.
  if(innerWidth<=600){
    card.classList.remove("capital-property-side-card");
    const w=card.getBoundingClientRect();
    card.style.left=Math.round(Math.max(8,(innerWidth-w.width)/2))+"px";
    card.style.top=Math.round(Math.max(8,(innerHeight-w.height)/2))+"px";
    return;
  }
  if(boardView==="3d"&&cap3d.ready&&cap3d.renderer&&cap3d.camera&&cap3d.tiles.has(Number(tid))){
    const rect=cap3d.renderer.domElement.getBoundingClientRect(),entry=cap3d.tiles.get(Number(tid)),point=cap3d.tmpV;
    point.set(entry.group.position.x,.3,entry.group.position.z).project(cap3d.camera);
    const ax=rect.left+(point.x+1)*.5*rect.width,ay=rect.top+(1-point.y)*.5*rect.height;
    const left=Math.max(8,Math.min(innerWidth-cr.width-8,ax+(ax<innerWidth*.5?18:-cr.width-18)));
    const top=Math.max(8,Math.min(innerHeight-cr.height-8,ay-cr.height*.5));
    card.style.left=Math.round(left)+"px";card.style.top=Math.round(top)+"px";return;
  }
  const tile=document.getElementById("tile-"+tid),board=document.getElementById("board");
  if(!tile||!board)return;
  const br=board.getBoundingClientRect(),tr=tile.getBoundingClientRect();
  if(isSide){
    const preferredLeft=grid.c===1?tr.right+12:tr.left-cr.width-12;
    const left=Math.max(8,Math.min(innerWidth-cr.width-8,preferredLeft));
    const top=Math.max(8,Math.min(innerHeight-cr.height-8,tr.top+tr.height/2-cr.height/2));
    card.style.left=Math.round(left)+"px";card.style.top=Math.round(top)+"px";return;
  }
  const leftMin=Math.max(8,br.left+10),leftMax=Math.max(leftMin,Math.min(innerWidth-cr.width-8,br.right-cr.width-10));
  const left=Math.max(leftMin,Math.min(leftMax,tr.left+tr.width/2-cr.width/2));
  let top=tr.bottom+12;
  if(top+cr.height>Math.min(innerHeight,br.bottom)-10)top=tr.top-cr.height-12;
  const topMin=Math.max(8,br.top+10),topMax=Math.max(topMin,Math.min(innerHeight-cr.height-8,br.bottom-cr.height-10));
  top=Math.max(topMin,Math.min(topMax,top));
  card.style.left=Math.round(left)+"px";card.style.top=Math.round(top)+"px";
}
function closeHumanAction(p,action){
  if(!validTurn(p)||state!==STATES.TILE_ACTION)return;clearModal();if(typeof action==="function")action();else completeTileAction(p);
}

/* Leaving jail. Paying the fine opens the cell and ends the turn on Just
   Visiting, with no roll. The Get Out of Jail Free card opens the cell and the
   player keeps the turn, rolling with Roll Dice when ready.
   Shared by the local jail dialog and the host acting on a guest's choice. */
function leaveJail(p,how){
  if(!p||!p.inJail)return false;
  if(how==="pay"){
    const fineAmt=jailFineAmount();if(p.money<fineAmt)return false;
    clearModal();p.money-=fineAmt;addVacationCash(fineAmt);SFX.penalty();
    log(`${playerLabel(p)} pays $${fineAmt} and leaves Jail.`);
    showActionEvent("jailfee",p,{titleEn:"JAIL FEE PAID",detailEn:`Paid $${fineAmt} to leave Jail`,amount:-fineAmt,icon:"🔓",tone:"red",duration:1450});
  }else{
    if(!(p.getOutCards>0))return false;
    clearModal();useJailCard(p);SFX.coin();
    log(`${playerLabel(p)} uses a Get Out of Jail Free card and leaves Jail.`);
  }
  p.inJail=false;p.jailAttempts=0;
  renderPlayers();renderTokens();
  // Paying ends the turn: the player stays on Just Visiting and rolls next turn.
  if(how==="pay"){endTurn(p);return true;}
  if(state!==STATES.WAITING_FOR_ROLL)setState(STATES.WAITING_FOR_ROLL);
  updateBadge();
  if(mp.active&&mp.host)mpPublishSnapshot(true);
  return true;
}

function showJailModal(p){
  const remoteTurn=mp.active&&mp.host&&!mpIsLocalPlayer(p);
  const jailHtml=`<div class="modal-bg"><div class="modal"><h3>You're in Jail</h3><p>${"Choose how to leave."}</p><div class="modal-btns" style="flex-wrap:wrap"><button class="btn yes" id="jRoll">Roll for a double</button><button class="btn no" id="jPay" ${p.money<jailFineAmount()?"disabled":""}>Pay $${jailFineAmount()}</button>${p.getOutCards?`<button class="btn no" id="jCard">Use Get Out of Jail Free</button>`:""}</div></div></div>`;
  if(remoteTurn){
    // Facts only: the guest rebuilds the dialog with its own language and
    // its own escaping. p.money/getOutCards are read from the player's
    // already-applied state on the guest, so nothing is sent here.
    authoritativeModalData={kind:"jail"};
    modalRoot.innerHTML="";modalOpen=false;modalKind="jail";updateBadge();mpPublishSnapshot(true);return;
  }
  authoritativeModalData=null;
  const root=openModal(jailHtml,"jail");
  if(!root)return;
  root.querySelector("#jRoll").onclick=()=>{if(remoteTurn)return;clearModal();beginTurnRoll(p,true);};
  root.querySelector("#jPay").onclick=()=>{if(!remoteTurn)leaveJail(p,"pay");};
  const card=root.querySelector("#jCard");if(card)card.onclick=()=>{if(!remoteTurn)leaveJail(p,"card");};
  // Clicking the backdrop only hides the dialog; "Roll Dice" reopens it. It no longer forfeits the turn.
  root.onclick=e=>{if(!remoteTurn&&e.target===root)clearModal();};
}

function propertyGroupProgress(t,pid){
  if(!t||t.type!=="prop")return {owned:0,total:0,complete:false};
  const group=groupTiles(t),owned=group.filter(x=>x.owner===pid).length;
  return {owned,total:group.length,complete:group.length>0&&owned===group.length};
}
function propertyRentLadderHtml(t){
  if(!t||t.type!=="prop")return "";
  const labels=(["Base","Monopoly","1 house","2 houses","3 houses","4 houses","Hotel"]);
  const ladder=rentLadder(t);
  const values=[ladder[0],ladder[0]*2,ladder[1],ladder[2],ladder[3],ladder[4],ladder[5]];
  const current=t.hotel?6:(t.houses>0?1+t.houses:(hasMonopoly(t.owner,t.group)?1:0));
  return `<div class="capital-rent-ladder capital-rent-ladder-7">${labels.map((label,i)=>`<div class="capital-rent-step ${i===current?'active':''}"><span>${escapeHtml(label)}</span><strong>$${values[i]}</strong></div>`).join("")}</div>`;
}
function propertyRentTableHtml(t){
  if(!t)return "";
  let labels=[],values=[],current=-1;
  if(t.type==="prop"){
    labels=["with rent","with one house","with two houses","with three houses","with four houses","with a hotel"];
    values=rentLadder(t);current=t.hotel?5:Math.max(0,Math.min(4,Number(t.houses)||0));
  }else if(t.type==="station"){
    const label=tileLabel(t).toLowerCase().includes("airport")?"airport":"station";
    labels=[`one ${label} is owned`,`2 ${label}s are owned`,`3 ${label}s are owned`,`4 ${label}s are owned`];
    values=[25,50,100,200].map(n=>`$${n}`);
    if(t.owner!=null){const owned=TILES.filter(x=>x.type==="station"&&x.owner===t.owner&&!x.mortgaged).length;if(owned)current=Math.min(3,owned-1);}
  }else if(t.type==="util"){
    labels=["one company is owned","both companies are owned"];
    values=["4 × dice roll","10 × dice roll"];
    if(t.owner!=null){const owned=TILES.filter(x=>x.type==="util"&&x.owner===t.owner&&!x.mortgaged).length;if(owned)current=Math.min(1,owned-1);}
  }else return "";
  return `<div class="capital-property-2d-table"><div class="capital-property-2d-table-head"><span>when</span><span>get</span></div>${labels.map((label,i)=>`<div class="capital-property-2d-rent-row${i===current?" is-current":""}"><span>${label}</span><strong>${t.type==="prop"?`$${values[i]}`:values[i]}</strong></div>`).join("")}</div>`;
}
const actionEventQueue=[];let actionEventBusy=false,actionEventTimer=null;
function actionEventAvatar(p){
  // The board's own token, in the player's colour (grey when nobody is named).
  return `<div class="capital-action-avatar${p?"":" neutral"}" aria-hidden="true"><span class="cap-token" style="--pc:${p?.color||"#8f9aad"}"></span></div>`;
}
function showActionEvent(kind,p,{titleEn,detailEn="",amount=null,icon="✦",tone="gold",duration=1450}={}){
  actionEventQueue.push({kind,p,titleEn,detailEn,amount,icon,tone,duration,at:Date.now()});
  /* One card is on screen at a time and each holds it for its whole duration, so
     a turn that produces several events drains far slower than it makes them -
     a bot building a house alone can queue three. The queue had no ceiling, so it
     grew for the rest of the session and cards kept arriving long after the game
     had moved on. When it backs up, the oldest entries are the most stale, so
     those are the ones to drop. */
  if(actionEventQueue.length>6)actionEventQueue.splice(0,actionEventQueue.length-6);
  // In multiplayer the host is authoritative, so action-event overlays are
  // broadcast separately from the state snapshot. This makes purchase/rent/
  // tax/etc. notifications appear on every connected screen, not only locally.
  if(mp.active&&mp.host&&mp.connected){
    mpSend({kind:"actionEvent",playerId:p?.id??null,event:{kind,titleEn,detailEn,amount,icon,tone,duration}});
  }
  if(!actionEventBusy)runActionEventQueue();
}
function runActionEventQueue(){
  if(actionEventBusy||!actionEventQueue.length)return;
  while(actionEventQueue.length&&Date.now()-actionEventQueue[0].at>5000)actionEventQueue.shift();
  if(!actionEventQueue.length)return;
  actionEventBusy=true;
  const ev=actionEventQueue.shift();
  const old=document.querySelector(".capital-action-event");if(old)old.remove();
  const title=ev.titleEn;
  const detail=ev.detailEn;
  const amount=ev.amount==null?"":`<strong class="capital-action-amount ${ev.amount<0?"negative":"positive"}">${ev.amount>0?"+":""}$${Math.abs(ev.amount)}</strong>`;
  const root=document.createElement("div");root.className=`capital-action-event tone-${["gold","red","green","blue"].includes(ev.tone)?ev.tone:"gold"}`;root.setAttribute("role","status");root.innerHTML=`<div class="capital-action-card"><div class="capital-action-icon">${escapeHtml(ev.icon)}</div>${actionEventAvatar(ev.p)}<div class="capital-action-copy"><span class="capital-action-player">${escapeHtml(ev.p?playerLabel(ev.p):"")}</span><b>${escapeHtml(title)}</b>${detail?`<small>${escapeHtml(detail)}</small>`:""}</div>${amount}</div>`;
  document.body.appendChild(root);
  try{
    const c=boardView!=="3d"&&document.getElementById("center");
    const r=c&&c.offsetParent?c.getBoundingClientRect():null;
    if(r&&r.width>=360&&r.height>=260){
      root.style.setProperty("top",Math.round(r.top+14)+"px","important");
      root.style.setProperty("left",Math.round(r.left+r.width/2)+"px","important");
      root.style.setProperty("width",`min(440px,${Math.round(r.width-28)}px)`,"important");
    }
  }catch(_){}
  const done=()=>{if(root.parentNode)root.remove();actionEventBusy=false;actionEventTimer=setTimeout(runActionEventQueue,80);};
  const duration=Math.max(350,Math.min(2800,Number(ev.duration)||1450));
  actionEventTimer=setTimeout(done,duration*(isFast()?.6:1)*(actionEventQueue.length>2?.65:1));
}
function clearActionEventQueue(){clearTimeout(actionEventTimer);actionEventTimer=null;actionEventQueue.length=0;const el=document.querySelector(".capital-action-event");if(el)el.remove();actionEventBusy=false;}

function showPropertyAcquiredFx(p,t){
  const old=document.querySelector(".capital-acquired-fx");if(old)old.remove();
  const cell=document.getElementById("tile-"+t.id);if(cell){cell.classList.remove("capital-purchased");void cell.offsetWidth;cell.classList.add("capital-purchased");setTimeout(()=>cell.classList.remove("capital-purchased"),1050);}
  showActionEvent("purchase",p,{titleEn:"PROPERTY ACQUIRED",detailEn:`${tileLabel(t)} · $${t.price}`,amount:-t.price,icon:"🏠",tone:"gold",duration:1450});
}
function showBuyModal(p,t){
  // In multiplayer, only the player whose turn it is may see/click the purchase controls.
  // The host still keeps the authoritative modal state, but its local UI is passive for remote turns.
  const remoteTurn=mp.active&&mp.host&&!mpIsLocalPlayer(p);
  const isProp=t.type==="prop";
  const color=GROUP_UI[t.group]||"#6d7cff";
  const glow=(GROUP_UI[t.group]||"#6d7cff")+"55";
  const progress=isProp?propertyGroupProgress(t,p.id):{owned:0,total:0,complete:false};
  const groupLine=isProp?`${progress.owned} / ${progress.total} ${"properties in group"}`:"";
  const houseCost=isProp?HOUSE_COST[t.group]:0;
  const rentLine=isProp?`<div class="capital-monopoly-card"><div class="capital-monopoly-head"><span>${"MONOPOLY PROGRESS"}</span><strong>${escapeHtml(groupLine)}</strong></div><div class="capital-monopoly-track"><div class="capital-monopoly-fill" style="--property-color:${color};--property-glow:${glow};width:${progress.total?Math.round(progress.owned/progress.total*100):0}%"></div></div></div>${propertyRentLadderHtml(t)}`:"";
  const extra=isProp?`<div class="capital-property-stats"><div class="capital-property-stat"><span>${"Base rent"}</span><strong>$${t.rent}</strong></div><div class="capital-property-stat"><span>${"Monopoly rent"}</span><strong>$${t.rent*2}</strong></div><div class="capital-property-stat"><span>${"House cost"}</span><strong>$${houseCost}</strong></div></div>`:`<div class="capital-property-stats"><div class="capital-property-stat"><span>${"Purchase"}</span><strong>$${t.price}</strong></div><div class="capital-property-stat"><span>${"Current rent"}</span><strong>$${calcRent(t)}</strong></div><div class="capital-property-stat"><span>${"Type"}</span><strong>${escapeHtml(propertyGroupLabel(t))}</strong></div></div>`;
  const buyModalHtml=`<div class="modal-bg capital-property-modal-bg" data-action-close="1" data-tile-id="${t.id}"><div class="modal capital-property-modal" style="--property-color:${color};--property-glow:${glow}"><div class="capital-property-hero"><div class="capital-property-kicker"><span class="capital-property-swatch" style="background:${color}"></span>${escapeHtml(propertyGroupLabel(t))}</div><div class="capital-property-title">${escapeHtml(tileLabel(t))}</div><div class="capital-property-price">$${t.price}</div><div class="capital-property-owner"><span class="capital-property-owner-dot" style="background:${color}"></span>${"Available to buy"}</div></div><div class="capital-property-body">${extra}${rentLine}<div class="capital-property-actions capital-property-actions-buy"><button class="btn yes capital-property-buy capital-primary-action" id="buyYes" ${p.money<t.price?"disabled":""}>💰 ${`Buy for $${t.price}`}</button><button class="btn no capital-property-auction" id="buyNo">${"↳ Skip purchase → auction"}</button></div><p class="capital-property-note">${"If you skip a free property, it immediately goes to a live auction. Every bid resets the timer."}</p></div></div></div>`;
  // For a remote turn the host must keep the authoritative modal state,
  // but must NOT display that modal to the host. The actual player receives
  // the same HTML in the next snapshot and sees it locally.
  if(remoteTurn){
    // Keep the authoritative dialog as state only. Never host markup: the
    // host must not render this locally, and the guest renders its own.
    authoritativeModalData={kind:"buy",tileId:Number(t.id),playerId:p.id};
    modalRoot.innerHTML="";
    modalOpen=false;
    modalKind="buy";
    updateBadge();
    mpPublishSnapshot(true);
    return;
  }
  authoritativeModalData=null;
  const bg=openModal(buyModalHtml,"buy");
  if(!bg)return;
  if(tutorialActive&&tutorialStep<=2)tutorialShow(2,bg.querySelector("#buyYes"));
  const finishBuy=()=>{
    if(remoteTurn||p.money<t.price)return;
    p.money-=t.price;t.owner=p.id;playPurchaseSfx();log(`${playerLabel(p)} purchased "${tileLabel(t)}" for $${t.price}.`);
    if(mp.active&&mp.host)mpRealtimeEvent("PROPERTY_BOUGHT",{playerId:p.mpClientId||null,playerIndex:p.id,tileId:t.id,price:t.price});
    clearModal();renderTokens();renderPlayers();saveGame();showPropertyAcquiredFx(p,t);tutorialAfterBuy(t);
    const localRun=runId;setTimeout(()=>{if(validRun(localRun)&&validTurn(p)&&state===STATES.TILE_ACTION&&!modalOpen)completeTileAction(p);},isFast()?300:700);
  };
  const buy=bg.querySelector("#buyYes");if(buy)buy.onclick=finishBuy;
  const no=bg.querySelector("#buyNo");if(no)no.onclick=()=>{
    if(remoteTurn)return;
    clearModal();
    if(gameSettings.auctionOnDecline){startHumanAuction(p,t);return;}
    log(`${playerLabel(p)} declined to buy "${tileLabel(t)}".`);
    const localRun=runId;
    setTimeout(()=>{if(validRun(localRun)&&validTurn(p)&&state===STATES.TILE_ACTION&&!modalOpen)completeTileAction(p);},isFast()?300:700);
  };
  // Keep the purchase decision open when the player clicks empty board space.
  // Only the explicit Buy or Skip/Auction buttons should resolve this turn action.
  bg.onclick=e=>{if(e.target===bg){e.preventDefault();e.stopPropagation();}};
}
// Confirmation hooks: original logic first, 3D effect after. Never reversed.
const __capFxOrigAcquired=showPropertyAcquiredFx;
showPropertyAcquiredFx=function(p,t){__capFxOrigAcquired(p,t);try{cap3dFxPurchase(p,t);}catch(_){}};
const __capFxOrigActionEvent=showActionEvent;
showActionEvent=function(kind,p,ev){
  __capFxOrigActionEvent(kind,p,ev);
  try{
    const amt=ev&&ev.amount;
    if(!amt)return;
    if(kind==="rent-in")showRentIndicator(p,amt);
    /* Both board views. Each renderer ignores the other's view, so this covers
       the 3D board and the 2D board without either knowing about the other.
       "rent-in" is the landlord's side of a rent payment; until now the payout
       was only ever reported against the player who paid it. */
    if(kind==="rent"||kind==="tax"||kind==="go"||kind==="cardmoney"||kind==="jailfee"||kind==="rent-in"){
      cap3dFxFloat(p,amt);
      cap2dFxFloat(p,amt);
    }
  }catch(_){}
};
