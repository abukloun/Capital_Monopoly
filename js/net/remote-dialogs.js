"use strict";
/* ---- Remote turn dialogs: render from state, never from host markup ----
   mpRenderModal rebuilds a dialog with this client's own language and its own
   escapeHtml calls, using the same builder the host would have used. The
   builder re-reads live state (prices, money, jail cards) rather than being
   told a price by the host, so a lying host cannot display a fabricated
   dialog to anyone. */
function mpModalSig(d){
  if(!d)return "";
  const t=d.kind==="buy"?TILES[Number(d.tileId)]:null;
  const p=players.find(x=>x&&x.id===Number(d.playerId))||currentPlayer();
  // The debt dialog also depends on how much the player can still raise, so the
  // signature has to move when an asset is sold - otherwise the guest would keep
  // the stale list of buttons and the stale shortfall.
  const raisable=d.kind==="debt"&&p?playerLiquidations(p).map(x=>x.kind+x.t.id+x.amount).join(","):"";
  /* debtConfirmOpen is in the signature because the dialog it builds now has
     two states. Without it a guest whose debt figures changed while the
     confirmation was open would be redrawn into the main screen by an
     unrelated snapshot and the warning they were reading would vanish. */
  const confirm=d.kind==="debt"?(debtConfirmOpen?"1":"0"):"";
  return [d.kind,d.tileId,d.deck,d.index,d.amount,p?p.money:"",p?p.getOutCards:"",raisable,confirm].join("|");
}
function mpRenderModal(d){
  try{
    const kind=d&&d.kind;
    if(kind==="jail"){
      const p=currentPlayer();
      if(!p)return "";
      return `<div class="modal-bg"><div class="modal"><h3>🔒 ${"You're in Jail"}</h3><p>${"Choose how to leave."}</p><div class="modal-btns" style="flex-wrap:wrap"><button class="btn yes" id="jRoll">🎲 ${"Roll for double"}</button><button class="btn no" id="jPay" ${p.money<jailFineAmount()?"disabled":""}>💵 $${jailFineAmount()}</button>${p.getOutCards?`<button class="btn no" id="jCard">🎟 ${"Get Out Free"}</button>`:""}</div></div></div>`;
    }
    if(kind==="buy"){
      const t=TILES[Number(d.tileId)];
      if(!t||t.owner!=null)return "";
      const p=players.find(x=>x&&x.id===Number(d.playerId))||currentPlayer();
      if(!p)return "";
      const isProp=t.type==="prop";
      const color=GROUP_UI[t.group]||"#6d7cff";
      const glow=(GROUP_UI[t.group]||"#6d7cff")+"55";
      const progress=isProp?propertyGroupProgress(t,p.id):{owned:0,total:0,complete:false};
      const groupLine=isProp?`${progress.owned} / ${progress.total} ${"properties in group"}`:"";
      const houseCost=isProp?HOUSE_COST[t.group]:0;
      const rentLine=isProp?`<div class="capital-monopoly-card"><div class="capital-monopoly-head"><span>${"MONOPOLY PROGRESS"}</span><strong>${escapeHtml(groupLine)}</strong></div><div class="capital-monopoly-track"><div class="capital-monopoly-fill" style="--property-color:${color};--property-glow:${glow};width:${progress.total?Math.round(progress.owned/progress.total*100):0}%"></div></div></div>${propertyRentLadderHtml(t)}`:"";
      const extra=isProp?`<div class="capital-property-stats"><div class="capital-property-stat"><span>${"Base rent"}</span><strong>$${t.rent}</strong></div><div class="capital-property-stat"><span>${"Monopoly rent"}</span><strong>$${t.rent*2}</strong></div><div class="capital-property-stat"><span>${"House cost"}</span><strong>$${houseCost}</strong></div></div>`:`<div class="capital-property-stats"><div class="capital-property-stat"><span>${"Purchase"}</span><strong>$${t.price}</strong></div><div class="capital-property-stat"><span>${"Current rent"}</span><strong>$${calcRent(t)}</strong></div><div class="capital-property-stat"><span>${"Type"}</span><strong>${escapeHtml(propertyGroupLabel(t))}</strong></div></div>`;
      return `<div class="modal-bg capital-property-modal-bg" data-action-close="1" data-tile-id="${t.id}"><div class="modal capital-property-modal" style="--property-color:${color};--property-glow:${glow}"><div class="capital-property-hero"><div class="capital-property-kicker"><span class="capital-property-swatch" style="background:${color}"></span>${escapeHtml(propertyGroupLabel(t))}</div><div class="capital-property-title">${escapeHtml(tileLabel(t))}</div><div class="capital-property-price">$${t.price}</div><div class="capital-property-owner"><span class="capital-property-owner-dot" style="background:${color}"></span>${"Available to buy"}</div></div><div class="capital-property-body">${extra}${rentLine}<div class="capital-property-actions capital-property-actions-buy"><button class="btn yes capital-property-buy capital-primary-action" id="buyYes" ${p.money<t.price?"disabled":""}>💰 ${`Buy for $${t.price}`}</button><button class="btn no capital-property-auction" id="buyNo">${"↳ Skip purchase → auction"}</button></div><p class="capital-property-note">${"If you skip a free property, it immediately goes to a live auction. Every bid resets the timer."}</p></div></div></div>`;
    }
    if(kind==="debt"){
      const p=players.find(x=>x&&x.id===Number(d.playerId))||currentPlayer();
      if(!p)return "";
      return debtDialogHtml(p,Number(d.amount)||0,d.creditorId!=null?Number(d.creditorId):null,d.reason||"");
    }
    if(kind==="card"){
      const table=d.deck==="chance"?CHANCE_CARDS:CHEST_CARDS;
      const raw=table[Number(d.index)];
      if(!raw)return "";
      const card={...raw,deck:d.deck,index:Number(d.index)};
      const p=players.find(x=>x&&x.id===Number(d.playerId))||currentPlayer();
      if(!p)return "";
      const deckName=d.deck==="chance"?T("chance"):T("chest");
      return `<div class="modal-bg"><div class="modal capital-card-modal capital-card-${d.deck==="chance"?"chance":"chest"}"><div class="capital-card-kicker">${d.deck==="chance"?"❓":"📦"} ${escapeHtml(deckName)}</div><p class="capital-card-text">${escapeHtml(cardLabel(card))}</p>${cardAmountHtml(card,p)}<div class="modal-btns"><button class="btn yes" id="cardOk">${T("ok")}</button></div></div></div>`;
    }
  }catch(e){console.warn("CAPITAL remote modal render failed",e);}
  return "";
}
function mpBindRemoteModalActions(){
  if(mp.host||!mp.active)return;
  const root=modalRoot?.querySelector(".modal-bg");
  if(!root)return;
  if(root.dataset.remoteBound)return;
  root.dataset.remoteBound="1";
  if(modalKind==="buy"){
    const tileId=Number(root.dataset.tileId);
    root.querySelector("#buyYes")?.addEventListener("click",e=>{e.preventDefault();mpSend({kind:"action",playerId:mp.clientId,action:{type:"buyProperty",tileId}});});
    root.querySelector("#buyNo")?.addEventListener("click",e=>{e.preventDefault();mpSend({kind:"action",playerId:mp.clientId,action:{type:"declineProperty",tileId}});});
  }else if(modalKind==="jail"){
    root.querySelector("#jRoll")?.addEventListener("click",e=>{e.preventDefault();mpSend({kind:"action",playerId:mp.clientId,action:{type:"jailRoll"}});});
    root.querySelector("#jPay")?.addEventListener("click",e=>{e.preventDefault();mpSend({kind:"action",playerId:mp.clientId,action:{type:"jailPay"}});});
    root.querySelector("#jCard")?.addEventListener("click",e=>{e.preventDefault();mpSend({kind:"action",playerId:mp.clientId,action:{type:"jailCard"}});});
  }else if(modalKind==="card"){
    root.querySelector("#cardOk")?.addEventListener("click",e=>{e.preventDefault();mpSend({kind:"action",playerId:mp.clientId,action:{type:"cardOk"}});});
  }else if(modalKind==="debt"){
    // The guest does not touch its own money: every button is a request to the
    // host, which re-checks it and publishes the result. The host is the only
    // writer of state, so a guest that decided for itself could hand out a
    // property the host never agreed to sell.
    //
    // The two bankruptcy buttons are split here as they are in single player:
    // #debtAskBankrupt only opens the confirmation on this client and costs
    // nothing on the wire, while #debtGiveUp - which only exists once that
    // confirmation is showing - is the request that actually ends the game.
    root.addEventListener("click",e=>{
      const close=root.querySelector("#debtClose");
      if(close&&e.target===close){
        e.preventDefault();debtDialogDismissed=true;
        if(authoritativeModalData?.kind==="debt")lastRemoteDebtData={...authoritativeModalData};
        modalRoot.innerHTML="";modalOpen=false;modalKind=null;updateBadge();showDebtResumeButton();return;
      }
      const asset=e.target.closest("[data-kind]");
      if(asset){
        e.preventDefault();
        mpSend({kind:"action",playerId:mp.clientId,action:{type:"debtSell",tileId:Number(asset.dataset.tile),assetKind:String(asset.dataset.kind)}});
        return;
      }
      const pay=root.querySelector("#debtPay");
      if(pay&&e.target===pay){e.preventDefault();mpSend({kind:"action",playerId:mp.clientId,action:{type:"debtPay"}});return;}
      const ask=root.querySelector("#debtAskBankrupt");
      if(ask&&e.target===ask){e.preventDefault();debtConfirmOpen=true;mpRepaintDebtDialog();return;}
      const cancel=root.querySelector("#debtCancel");
      if(cancel&&e.target===cancel){e.preventDefault();debtConfirmOpen=false;mpRepaintDebtDialog();return;}
      const give=root.querySelector("#debtGiveUp");
      if(give&&e.target===give){e.preventDefault();mpSend({kind:"action",playerId:mp.clientId,action:{type:"debtGiveUp"}});return;}
    });
  }
}

function mpExecuteAction(msg){
  const p=players.find(x=>x&&x.mpClientId===msg.playerId)||null;
  if(!p||p.bankrupt||p.left)return;
  const a=msg.action||{};
  const isTurn=validTurn(p);

  if(a.type==="roll"){
    if(!isTurn||state!==STATES.WAITING_FOR_ROLL||modalOpen)return;
    // The host is authoritative. A remote player's roll must be executed
    // on the host without passing through rollDice(), because rollDice()
    // intentionally rejects players who are not local to this browser.
    ensureAudio();
    if(p.inJail){
      // The remote client will receive the jail state and can send one of
      // jRoll/jPay/jCard actions back to the host.
      showJailModal(p);
      return;
    }
    const override=Array.isArray(devDiceOverride)&&devDiceOverride.length===2?[...devDiceOverride]:null;
    if(override)devDiceOverride=null;
    const d1=override?override[0]:1+Math.floor(Math.random()*6);
    const d2=override?override[1]:1+Math.floor(Math.random()*6);
    setState(STATES.ROLLING);
    beginTurnRoll(p,false,d1,d2);
    return;
  }

  if(a.type==="endTurn"){
    if(!isTurn||state!==STATES.TURN_END||modalOpen)return;
    endTurn(p,true);
    return;
  }

  if(a.type==="buyProperty"){
    const t=TILES[Number(a.tileId)];
    if(!isTurn||state!==STATES.TILE_ACTION||modalKind!=="buy"||!t||p.pos!==t.id||t.owner!=null||p.money<t.price)return;
    p.money-=t.price;t.owner=p.id;playPurchaseSfx();log(`${playerLabel(p)} purchased "${tileLabel(t)}" for $${t.price}.`);
    if(mp.active&&mp.host)mpRealtimeEvent("PROPERTY_BOUGHT",{playerId:p.mpClientId||null,playerIndex:p.id,tileId:t.id,price:t.price});
    clearModal();renderTokens();renderPlayers();saveGame();showPropertyAcquiredFx(p,t);
    const localRun=runId;setTimeout(()=>{if(validRun(localRun)&&validTurn(p)&&state===STATES.TILE_ACTION&&!modalOpen)completeTileAction(p);},90);
    return;
  }

  if(a.type==="declineProperty"){
    const t=TILES[Number(a.tileId)];
    if(!isTurn||state!==STATES.TILE_ACTION||modalKind!=="buy"||!t||p.pos!==t.id||t.owner!=null)return;
    clearModal();
    if(gameSettings.auctionOnDecline){startHumanAuction(p,t);return;}
    log(`${playerLabel(p)} declined to buy "${tileLabel(t)}".`);
    const localRun=runId;
    setTimeout(()=>{if(validRun(localRun)&&validTurn(p)&&state===STATES.TILE_ACTION&&!modalOpen)completeTileAction(p);},90);
    return;
  }

  if(a.type==="dismissProperty"){
    /* No current client sends this - the guest's Close button is gone. It stays
       because a client running an older build can still be in the room, and a
       host that dropped this branch would hold the buy modal for that player
       forever and stall their turn. Cheap to keep, expensive to lose. */
    const t=TILES[Number(a.tileId)];
    if(!isTurn||state!==STATES.TILE_ACTION||modalKind!=="buy"||!t||p.pos!==t.id||t.owner!=null)return;
    // Same distinction as the single-player dialog: the property stays with
    // the bank and no auction starts. The turn still has to end, otherwise the
    // host sits in TILE_ACTION with no modal and Roll Dice never comes back.
    clearModal();
    log(`${playerLabel(p)} declined to buy "${tileLabel(t)}".`);
    const localRun=runId;
    setTimeout(()=>{if(validRun(localRun)&&validTurn(p)&&state===STATES.TILE_ACTION&&!modalOpen)completeTileAction(p);},90);
    return;
  }

  if(a.type==="jailRoll"||a.type==="jailPay"||a.type==="jailCard"){
    if(!isTurn||modalKind!=="jail")return;
    if(a.type==="jailRoll"){clearModal();beginTurnRoll(p,true);return;}
    if(a.type==="jailPay"){const fineAmt=jailFineAmount();if(p.money<fineAmt)return;clearModal();p.money-=fineAmt;addVacationCash(fineAmt);SFX.penalty();p.inJail=false;p.jailAttempts=0;log(`${playerLabel(p)} pays $${fineAmt} and leaves Jail.`);renderPlayers();if(checkBankrupt(p,null)){endTurn(p);return;}beginTurnRoll(p,false);return;}
    if(p.getOutCards<=0)return;clearModal();useJailCard(p);p.inJail=false;p.jailAttempts=0;SFX.coin();log(`${playerLabel(p)} uses a Get Out of Jail Free card and leaves Jail.`);beginTurnRoll(p,false);return;
  }

  if(a.type==="cardOk"){
    if(!isTurn||modalKind!=="card"||!mpPendingCard||mpPendingCard.playerId!==p.id)return;
    const card=mpPendingCard.card;mpPendingCard=null;clearModal();applyCard(p,card);
    return;
  }

  if(a.type==="auctionBid"){
    if(activeAuction&&activeAuction.tile&&Number(a.tileId)===activeAuction.tile.id&&tIsFree(activeAuction.tile)){
      auctionPlaceBid(activeAuction,p,Number(a.amount));
    }
    return;
  }

  if(a.type==="debtSell"||a.type==="debtPay"||a.type==="debtGiveUp"){
    const d=mpPendingDebt;
    if(!d||d.playerId!==p.id)return;
    if(a.type==="debtGiveUp"){
      mpPendingDebt=null;
      authoritativeModalData=null;
      debtConfirmOpen=false;
      declareBankruptcy(p,d.creditorId);
      try{modalRoot.innerHTML="";}catch(_){}
      modalOpen=false;modalKind=null;updateBadge();saveGame();mpPublishSnapshot(true);
      if(typeof d.onDone==="function")d.onDone(false);
      return;
    }
    if(a.type==="debtPay"){mpDebtSettle();return;}
    /* debtSell: the host re-derives the amount from the tile itself. A guest
       that asked for a bigger number is simply answered with the real one.

       An unknown tile, a tile the guest does not own, or a kind that is no
       longer sellable is REJECTED, not settled. All three used to fall through
       to mpDebtSettle(), which pays the debt if the money happens to be there
       and otherwise DECLARES BANKRUPTCY - so a guest whose list had gone stale
       (they sold the last house, or the host already sold it) could be bankrupted
       by a click on a row that should simply have done nothing. That is the one
       place in this flow where a duplicated or stale click could cost somebody
       the game, so it now only ever drops the request. */
    const t=TILES[Number(a.tileId)];
    if(!t||t.owner!==p.id){mpPublishSnapshot(true);return;}
    const kind=String(a.assetKind||"");
    if(!(kind==="mortgage"||kind==="sale"||kind==="house"||kind==="hotel"))return;
    const row=playerLiquidations(p).find(x=>x.t.id===t.id&&x.kind===kind);
    if(!row){mpPublishSnapshot(true);return;}
    applyLiquidation(p,row);
    playSellSfx();
    log(`${playerLabel(p)} ${kind==="mortgage"?"mortgages":kind==="sale"?"sells":"sells buildings"} on «${tileLabel(t)}» to cover a debt.`);
    renderTokens();renderPlayers();saveGame();
    // Still short: republish so the guest redraws with the new figures.
    authoritativeModalData={kind:"debt",playerId:p.id,amount:d.amount,creditorId:d.creditorId,reason:d.reason};
    modalOpen=false;modalKind="debt";updateBadge();mpPublishSnapshot(true);
    if(p.money>=Math.max(0,Math.floor(Number(d.amount)||0)))mpDebtSettle();
    return;
  }
  if(a.type==="propertyAction"){
    const t=TILES[Number(a.tileId)];
    if(!t||t.owner!==p.id||p.bankrupt||!isTurn||!(canManageTurn()||(mpPendingDebt&&mpPendingDebt.playerId===p.id)))return;
    if(a.action==="buildHouse"&&p.money>=HOUSE_COST[t.group]&&canBuildHouse(t)){p.money-=HOUSE_COST[t.group];t.houses=(t.houses||0)+1;playBuildSfx();log(`${playerLabel(p)} built a house on "${tileLabel(t)}".`);}
    else if(a.action==="buildHotel"&&p.money>=HOUSE_COST[t.group]&&canBuildHotel(t)){p.money-=HOUSE_COST[t.group];t.houses=0;t.hotel=true;playBuildSfx();log(`${playerLabel(p)} built a hotel on "${tileLabel(t)}".`);}
    else if(a.action==="sellHouse"&&(t.houses>0||t.hotel)){if(t.hotel){t.hotel=false;t.houses=4}else t.houses--;p.money+=HOUSE_COST[t.group]/2;playSellSfx();log(`${playerLabel(p)} sold buildings on "${tileLabel(t)}".`);}
    else if(a.action==="sellAllBuildings"&&t.type==="prop"&&(t.houses>0||t.hotel)){let sold=0;while(t.hotel||t.houses>0){if(t.hotel){t.hotel=false;t.houses=4;}else t.houses--;p.money+=HOUSE_COST[t.group]/2;sold++;}playSellSfx();log(`${playerLabel(p)} sold ${sold} building${sold===1?"":"s"} on "${tileLabel(t)}".`);}
    else if(a.action==="mortgage"&&canMortgage(t)){t.mortgaged=true;p.money+=Math.round(t.price/2);playMortgageSfx();log(`${playerLabel(p)} mortgaged "${tileLabel(t)}".`);}
    else if(a.action==="unmortgage"&&t.mortgaged){const cost=Math.round(t.price*.55);if(p.money<cost)return;p.money-=cost;t.mortgaged=false;playUnmortgageSfx();log(`${playerLabel(p)} unmortgaged "${tileLabel(t)}".`);}
    else return;
    renderTokens();renderPlayers();saveGame();
    if(mp.active&&mp.host)mpPublishSnapshot(true);
    return;
  }

  if(a.type==="tradeOffer"){
    if(mpPendingTrade)return;
    const to=players.find(x=>x&&x.id===Number(a.toPlayerId))||null;
    if(!to||to.bankrupt||to.id===p.id)return;
    const giveIds=(Array.isArray(a.giveTileIds)?a.giveTileIds:[]).map(Number).filter(n=>Number.isInteger(n));
    const getIds=(Array.isArray(a.getTileIds)?a.getTileIds:[]).map(Number).filter(n=>Number.isInteger(n));
    const cashGive=Math.max(0,Math.floor(Number(a.cashGive)||0));
    const cashGet=Math.max(0,Math.floor(Number(a.cashGet)||0));
    if(!giveIds.length&&!getIds.length&&!cashGive&&!cashGet)return;
    if(cashGive>p.money||cashGet>to.money)return;
    for(const id of giveIds){const t=TILES[id];if(!t||t.owner!==p.id||!isTradable(t))return;}
    for(const id of getIds){const t=TILES[id];if(!t||t.owner!==to.id||!isTradable(t))return;}
    mpPendingTrade={id:"trade_"+Date.now().toString(36)+Math.random().toString(36).slice(2,7),fromPlayerId:p.id,fromClientId:p.mpClientId||msg.playerId,toPlayerId:to.id,toClientId:to.mpClientId||null,giveTileIds:giveIds,getTileIds:getIds,cashGive,cashGet,createdAt:Date.now()};
    log(`${playerLabel(p)} offers a trade to ${playerLabel(to)}.`);
    renderPlayers();mpPublishSnapshot(true);try{syncMpTradeModal(true);}catch(_){}
    return;
  }

  if(a.type==="tradeResponse"){
    if(!mpPendingTrade)return;
    const tr=mpPendingTrade;
    if(p.id!==tr.toPlayerId)return;
    if(!a.accept){
      log(`${playerLabel(p)} declined the trade with ${playerLabel(players[tr.fromPlayerId])}.`);
      mpPendingTrade=null;mpLastTradeId=null;if(modalKind==="trade"){modalRoot.innerHTML="";modalOpen=false;modalKind=null;updateBadge();}mpPublishSnapshot(true);try{syncMpTradeModal(true);}catch(_){}
      return;
    }
    const from=players[tr.fromPlayerId]||null;
    const to=players[tr.toPlayerId]||null;
    if(!from||!to||from.bankrupt||to.bankrupt){mpPendingTrade=null;mpPublishSnapshot(true);return;}
    if(from.money<tr.cashGive||to.money<tr.cashGet){mpPendingTrade=null;mpPublishSnapshot(true);return;}
    for(const id of tr.giveTileIds){const t=TILES[id];if(!t||t.owner!==from.id||!isTradable(t)){mpPendingTrade=null;mpPublishSnapshot(true);return;}}
    for(const id of tr.getTileIds){const t=TILES[id];if(!t||t.owner!==to.id||!isTradable(t)){mpPendingTrade=null;mpPublishSnapshot(true);return;}}
    from.money-=tr.cashGive;to.money+=tr.cashGive;to.money-=tr.cashGet;from.money+=tr.cashGet;
    tr.giveTileIds.forEach(id=>{TILES[id].owner=to.id;});
    tr.getTileIds.forEach(id=>{TILES[id].owner=from.id;});
    playTradeSfx();
    log(`${playerLabel(from)} traded with ${playerLabel(to)}.`);
    showActionEvent("trade",from,{titleEn:"TRADE COMPLETED",detailEn:`With ${playerLabel(to)}`,amount:(tr.cashGet-tr.cashGive)||null,icon:"🤝",tone:"blue",duration:1600});
    mpPendingTrade=null;mpLastTradeId=null;if(modalKind==="trade"){modalRoot.innerHTML="";modalOpen=false;modalKind=null;updateBadge();}renderTokens();renderPlayers();mpPublishSnapshot(true);
    return;
  }

  if(a.type==="tradeCancel"){
    if(!mpPendingTrade)return;
    if(p.id!==mpPendingTrade.fromPlayerId)return;
    log(`${playerLabel(p)} cancelled the trade offer.`);
    mpPendingTrade=null;mpLastTradeId=null;if(modalKind==="trade"){modalRoot.innerHTML="";modalOpen=false;modalKind=null;updateBadge();}mpPublishSnapshot(true);
    return;
  }

  if(a.type==="devMoney"||a.type==="devZero"||a.type==="devWin"||a.type==="devLose"||a.type==="devTakeProps"||a.type==="devDice"){
    // Developer actions are never honoured in a multiplayer room.
    return;
  }
}
function mpProxyAction(action){
  if(!mp.active||mp.host||!mp.connected)return false;
  const me=mpLocalPlayer();
  if(!me||me.bankrupt||me.left)return false;
  return mpSend({kind:"action",playerId:mp.clientId,action});
}
/* ---------- Action panel: retarget Trade label/tooltip per mode ---------- */
function syncActionPanel(){
  const tradeBtn=document.getElementById("tradeBtn");
  if(tradeBtn){
    if(mp.active){
      tradeBtn.textContent="Trade";
      tradeBtn.dataset.tooltip="Trade cash and properties with another player.";
    }else{
      tradeBtn.dataset.tooltip="Trade cash and properties with bots.";
    }
  }
}
