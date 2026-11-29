"use strict";

/* ---------- Debt settlement ----------
   A human who cannot pay sees the amount owed, their cash, and one button per
   asset that can be sold or mortgaged. Nothing is sold until its button is
   pressed. A building returns half its cost, and a property can only be
   mortgaged once its group has no buildings. The dialog re-renders after each
   sale, so Pay unlocks as soon as the cash covers the debt.

   onDone(settled): true once the debt is paid, false on bankruptcy. */
/* The markup, separated from the wiring so the host's snapshot can hand the
   same dialog to a guest: the guest builds it from its own live state and its
   own language, exactly as it does for the jail and the purchase dialog. */
/* Whether the bankruptcy confirmation is showing instead of the main screen.
   Module scope rather than a closure local, because the dialog is rebuilt from
   scratch on every mortgage and the multiplayer path rebuilds it again from a
   snapshot - a local would be reset by the rebuild and the confirmation would
   never survive a repaint. Cleared by whoever ends the debt. */
let debtConfirmOpen=false;
let localDebtSession=null,debtDialogDismissed=false,lastRemoteDebtData=null;
const debtMoney=n=>"$"+Math.max(0,Math.floor(n)).toLocaleString("en-US");
function hideDebtResumeButton(){document.getElementById("debtResumeButton")?.remove();}
function showDebtResumeButton(){
  let button=document.getElementById("debtResumeButton");
  if(!button){button=document.createElement("button");button.id="debtResumeButton";button.type="button";button.className="capital-debt-resume";button.textContent="Payment due · Resume";document.body.appendChild(button);}
  button.onclick=()=>{
    if(localDebtSession){localDebtSession.resume();return;}
    if(mp.active&&lastRemoteDebtData){
      debtDialogDismissed=false;const data={...lastRemoteDebtData};authoritativeModalData=data;
      modalRoot.innerHTML=mpRenderModal(data);modalOpen=true;modalKind="debt";mp.lastModalSig=mpModalSig(data);mpBindRemoteModalActions();updateBadge();
      hideDebtResumeButton();
    }
  };
}

/* The bankruptcy step. Rendered instead of the main dialog rather than as a
   confirm() call: a native dialog cannot be styled, cannot name the creditor,
   and cannot say what happens to the assets - which is the part players
   actually need to know before agreeing to something irreversible. */
function debtConfirmHtml(p,amount,creditorId){
  const cash=Math.max(0,Math.floor(p.money));
  const owed=Math.max(0,Math.floor(amount));
  const creditor=creditorId!=null?players[creditorId]:null;
  const toCreditor=creditor?playerLabel(creditor):("the bank");
  const props=TILES.filter(t=>t.owner===p.id).length;
  return `<div class="modal-bg"><div class="modal capital-debt-modal">
    <div class="capital-debt-head">
      <div class="capital-debt-kicker">${"Confirm bankruptcy"}</div>
      <h3 class="capital-debt-title">${"This cannot be undone"}</h3>
    </div>
    <div class="capital-debt-confirm">
      <div class="capital-debt-warn">
        <h4>${`You still owe ${debtMoney(owed)}`}</h4>
        <p>${"Declaring bankruptcy removes you from the game permanently."}</p>
        <ul>
          <li>${`Your cash of <b>${debtMoney(cash)}</b> goes to <b>${escapeHtml(toCreditor)}</b>.`}</li>
          ${props?`<li>${`All <b>${props}</b> of your properties transfer to <b>${escapeHtml(toCreditor)}</b>.`}</li>`:""}
          ${p.getOutCards?`<li>${"Any Get Out of Jail card returns to the deck."}</li>`:""}
          <li>${"You will not play again in this game."}</li>
        </ul>
      </div>
      <div class="capital-debt-actions" style="grid-template-columns:1fr 1fr">
        <button class="btn yes" id="debtCancel">${"Keep playing"}</button>
        <button class="btn no capital-debt-give" id="debtGiveUp">${"Declare bankruptcy"}</button>
      </div>
    </div>
  </div></div>`;
}

function debtDialogHtml(p,amount,creditorId,reason){
  if(debtConfirmOpen)return debtConfirmHtml(p,amount,creditorId);
  const cash=Math.max(0,Math.floor(p.money));
  const owed=Math.max(0,Math.floor(amount));
  const short=Math.max(0,owed-cash);
  const creditor=creditorId!=null?players[creditorId]:null;
  const rows=playerLiquidations(p);
  /* A row, not a button styled as a card. The amount is the thing a player
     scans for when deciding how many assets to part with, so it gets its own
     tabular-nums column where the digits line up vertically; the action is a
     separate control on the right rather than the whole row, so a click can
     never land on an asset by accident while reading the list. */
  const assetHtml=rows.length?rows.map(x=>{
    const name=tileLabel(x.t);
    const kind=(x.kind==="mortgage"||x.kind==="sale")
      ?(x.t.type==="station"?("Airport"):x.t.type==="util"?("Utility"):("Property"))
      :(x.kind==="hotel"?("Hotel"):("House"));
    const act=x.kind==="mortgage"?("Mortgage"):x.kind==="sale"?("Sell property")
      :(x.kind==="hotel"?("Sell hotel"):("Sell house"));
    const action=x.kind==="mortgage"?`${"Mortgage"} ${name}`:x.kind==="sale"?`${"Sell"} ${kind.toLowerCase()} ${name}`:`${"Sell"} ${kind.toLowerCase()} on ${name}`;
    return `<div class="capital-debt-row">
      <div class="capital-debt-row-name"><b title="${escapeHtml(name)}">${escapeHtml(name)}</b><i>${escapeHtml(kind)}</i></div>
      <span class="capital-debt-row-amt">+${debtMoney(x.amount)}</span>
      <button class="btn no capital-debt-row-btn" data-kind="${x.kind}" data-tile="${x.t.id}" aria-label="${escapeHtml(action)}">${escapeHtml(act)}</button>
    </div>`;
  }).join(""):`<div class="capital-debt-empty">${"You have nothing left to sell."}</div>`;
  const canPay=owed>0&&cash>=owed;
  /* Named after the obligation, not after the player's situation: every state
     of this dialog is a debt the player is failing to meet, so "Unable to pay
     rent" would be wrong on the one tile where there is no rent. An income tax
     or an unpaid auction has no counterparty, so it gets the generic title. */
  const title=creditorId==null
    ?("Payment due")
    :("Unable to pay rent");
  return `<div class="modal-bg"><div class="modal capital-debt-modal">
    <div class="capital-debt-head">
      <div class="capital-debt-kicker">${"Payment required"}</div>
      <h3 class="capital-debt-title">${escapeHtml(title)}</h3>
      <p class="capital-debt-sub">${escapeHtml(reason||"")}${creditor?`${reason?" · ":""}${"Creditor"} <b>${escapeHtml(playerLabel(creditor))}</b>`:""}</p>
    </div>
    <div class="capital-debt-summary">
      <div class="capital-debt-fig"><span>${"Amount owed"}</span><strong>${debtMoney(owed)}</strong></div>
      <div class="capital-debt-fig"><span>${"Available cash"}</span><strong>${debtMoney(cash)}</strong></div>
      <div class="capital-debt-fig capital-debt-fig--${short?"gap":"clear"}">
        <span>${short?("Still needed"):("Fully covered")}</span>
        <strong>${short?debtMoney(short):("Ready")}</strong>
      </div>
    </div>
    <div class="capital-debt-assets-head">
      <h4>${"Raise funds"}</h4>
      <span>${"Sell buildings or property to cover your debt."}</span>
    </div>
    <div class="capital-debt-list">${assetHtml}</div>
    <div class="capital-debt-foot">
      <p class="capital-debt-hint${short?"":" is-clear"}">${short
        ?(`You still need <b>${debtMoney(short)}</b> to pay this debt.`)
        :("You can pay this debt now.")}</p>
      <div class="capital-debt-actions">
        <button class="btn yes" id="debtPay" ${canPay?"":"disabled"}>${`Pay ${debtMoney(owed)}`}</button>
        <button class="btn no capital-debt-give" id="debtAskBankrupt">${"Declare bankruptcy"}</button>
      </div>
      <button type="button" class="btn no" id="debtClose" style="width:100%;margin-top:9px">${"Close and manage properties"}</button>
    </div>
  </div></div>`;
}
function playerLiquidations(p){
  const buildings=[];
  TILES.forEach(t=>{
    if(t.owner!==p.id||t.type!=="prop")return;
    if(t.hotel)buildings.push({t,kind:"hotel",amount:Math.round(HOUSE_COST[t.group]/2)});
    else if(t.houses>0)buildings.push({t,kind:"house",amount:Math.round(HOUSE_COST[t.group]/2)});
  });
  // Cheapest first: covering a debt should cost the player as little as
  // possible, and the property they part with should be the one they mind least.
  // When mortgages are disabled for the room, allow a player to sell a clear
  // deed to the bank at half price rather than force bankruptcy while they
  // still own cities. Built groups must first sell their buildings.
  const props=TILES.filter(t=>t.owner===p.id&&!t.mortgaged&&["prop","station","util"].includes(t.type)&&!groupHasBuildings(t))
    .sort((a,b)=>(a.price||0)-(b.price||0))
    .map(t=>({t,kind:gameSettings.mortgageEnabled?"mortgage":"sale",amount:Math.round((t.price||0)/2)}));
  return [...buildings,...props];
}
function applyLiquidation(p,entry){
  const t=entry.t;
  if(entry.kind==="hotel"){t.hotel=false;t.houses=4;}
  else if(entry.kind==="house"){t.houses=Math.max(0,(t.houses||0)-1);}
  else if(entry.kind==="sale"){t.owner=null;t.houses=0;t.hotel=false;t.mortgaged=false;}
  else t.mortgaged=true;
  p.money=Math.max(0,p.money+entry.amount);
}
/* Re-entrancy guard for the debt dialog: a fast double click must not sell
   the same asset twice while the dialog is being rebuilt. */
let debtBusy=false;
function openDebtDialog(p,amount,creditorId,reason,onDone){
  let done=false;
  debtConfirmOpen=false;debtDialogDismissed=false;
  const finish=(settled)=>{
    if(done)return;
    done=true;debtConfirmOpen=false;
    localDebtSession=null;debtDialogDismissed=false;lastRemoteDebtData=null;hideDebtResumeButton();
    try{clearModal();}catch(_){}
    onDone&&onDone(settled);
  };
  const render=()=>{
    if(done)return;
    /* Re-render by closing first. openModal refuses to open while a dialog is
       already up - it returns null and leaves the old markup in place - so
       swapping the contents without closing would silently do nothing, and the
       shortfall and the pay button would stay frozen on the figures from the
       moment the dialog first appeared. */
    clearModal();
    const bg=openModal(debtDialogHtml(p,amount,creditorId,reason),"debt");
    if(!bg)return;
    localDebtSession={p,amount,creditorId,reason,resume:render};hideDebtResumeButton();
    bg.addEventListener("click",e=>{
      const b=e.target.closest("[data-kind]");
      if(b&&!b.disabled){
        if(debtBusy)return;
        /* Re-validate against live state instead of trusting the row that was
           on screen. The list is rebuilt after every sale, so a stale click can
           name an asset that is already mortgaged or a house that is already
           gone; playerLiquidations is the single source of truth for what may
           legally be sold, and it also carries the amount, so the number here
           always matches the engine's rather than being re-derived here. */
        const t=TILES[Number(b.dataset.tile)];
        if(!t)return;
        const entry=playerLiquidations(p).find(x=>x.t.id===t.id&&x.kind===b.dataset.kind);
        if(!entry){render();return;}
        debtBusy=true;
        try{
          applyLiquidation(p,entry);
          playSellSfx();
          log(`${playerLabel(p)} ${entry.kind==="mortgage"?"mortgages":"sells"} on «${tileLabel(t)}» to cover a debt.`);
          renderTokens();renderPlayers();saveGame();
        }finally{debtBusy=false;}
        render();
        return;
      }
      // Clicking the backdrop must not decide the player's money for them.
      if(e.target===bg)return;
    });
    const pay=bg.querySelector("#debtPay");
    if(pay)pay.onclick=()=>{
      const owed=Math.max(0,Math.floor(Number(amount)||0));
      const creditor=creditorId!=null?players[creditorId]:null;
      /* Re-check against live cash, not the disabled attribute: the attribute
         can be a frame behind after a sale, and paying on a stale button would
         let the creditor take money the player no longer has. */
      if(p.money<owed)return;
      p.money-=owed;
      if(creditor&&!creditor.bankrupt)creditor.money+=owed;
      log(`${playerLabel(p)} pays $${owed}.`);
      SFX.coin();renderTokens();renderPlayers();saveGame();
      finish(true);
    };
    /* Bankruptcy takes two presses. The first opens the confirmation, which
       names the creditor and spells out what leaves the player; the second is
       the only one that ends the game. */
    const ask=bg.querySelector("#debtAskBankrupt");
    if(ask)ask.onclick=()=>{if(debtBusy)return;debtConfirmOpen=true;render();};
    const cancel=bg.querySelector("#debtCancel");
    if(cancel)cancel.onclick=()=>{debtConfirmOpen=false;render();};
    const give=bg.querySelector("#debtGiveUp");
    if(give)give.onclick=()=>{
      if(debtBusy)return;
      debtBusy=true;
      try{declareBankruptcy(p,creditorId);saveGame();}
      finally{debtBusy=false;}
      finish(false);
    };
    const close=bg.querySelector("#debtClose");
    if(close)close.onclick=()=>{clearModal();showDebtResumeButton();};
  };
  localDebtSession={p,amount,creditorId,reason,resume:render};
  render();
}
/* The host's side of the debt dialog. The host parks the turn, publishes the
   facts, and waits; every button the guest presses arrives back here as an
   action and is re-checked against live state before anything moves. When the
   money finally covers the figure, the parked callback runs and the turn
   carries on exactly as if the player had paid from cash on hand. */
let mpPendingDebt=null;
function mpDebtSettle(){
  const d=mpPendingDebt;
  if(!d)return;
  const p=players.find(x=>x&&x.id===Number(d.playerId));
  const owed=Math.max(0,Math.floor(Number(d.amount)||0));
  const creditor=d.creditorId!=null?players[d.creditorId]:null;
  /* A guest pressed Pay with a stale view of their cash. The money is not
     there, but this is not bankruptcy: the debt stays open and the guest gets
     the dialog back with the real figures. */
  if(p&&!p.bankrupt&&p.money<owed){
    mpPublishSnapshot(true);
    return;
  }
  mpPendingDebt=null;
  authoritativeModalData=null;
  debtConfirmOpen=false;
  if(!p||p.bankrupt){try{modalRoot.innerHTML="";}catch(_){}modalOpen=false;modalKind=null;updateBadge();mpPublishSnapshot(true);return;}
  p.money-=owed;
  if(creditor&&!creditor.bankrupt)creditor.money+=owed;
  log(`${playerLabel(p)} pays $${owed}.`);
  SFX.coin();renderTokens();renderPlayers();saveGame();
  try{modalRoot.innerHTML="";}catch(_){}
  modalOpen=false;modalKind=null;updateBadge();
  if(typeof d.onDone==="function")d.onDone(p.money>=0&&!p.bankrupt);
  mpPublishSnapshot(true);
}
/* One entry point for every payment. Cash that is already in hand is spent
   straight away; anything else asks the player to find the rest, and only
   falls back to the automatic liquidation if there is nobody to ask. */
function requirePayment(p,amount,creditorId,reason,onDone,continuation=null){
  const owed=Math.max(0,Math.floor(Number(amount)||0));
  if(!p||p.bankrupt){onDone&&onDone(false);return;}
  if(p.money>=owed){p.money-=owed;if(owed&&creditorId!=null){const c=players[creditorId];if(c&&!c.bankrupt)c.money+=owed;}onDone&&onDone(true);return;}
  const canAsk=(!mp.active&&!!p.human)||(mp.active&&mpIsLocalPlayer(p));
  /* A remote player is asked through the snapshot, exactly like the jail and
     the purchase dialog: the host keeps the turn parked and publishes facts
     only, the guest rebuilds the dialog in its own language from its own state,
     and every button comes back as an action the host re-checks. */
  if(mp.active&&mp.host&&!mpIsLocalPlayer(p)&&p.mpClientId){
    mpPendingDebt={playerId:p.id,amount:owed,creditorId:creditorId==null?null:Number(creditorId),reason:reason||"",onDone,continuation};
    authoritativeModalData={kind:"debt",playerId:p.id,amount:owed,creditorId:mpPendingDebt.creditorId,reason:mpPendingDebt.reason};
    debtConfirmOpen=false;
    modalRoot.innerHTML="";modalOpen=false;modalKind="debt";updateBadge();
    mpPublishSnapshot(true);
    return;
  }
  if(!canAsk){
    botRaiseCash(p,owed,Infinity);
    if(p.money>=owed){p.money-=owed;const c=creditorId!=null?players[creditorId]:null;if(owed&&c&&!c.bankrupt)c.money+=owed;onDone&&onDone(true);return;}
    declareBankruptcy(p,creditorId);onDone&&onDone(false);return;
  }
  if(mp.active&&mp.host&&!mpPendingDebt)mpPendingDebt={playerId:p.id,amount:owed,creditorId,reason,onDone,continuation};
  openDebtDialog(p,owed,creditorId,reason,settled=>{mpPendingDebt=null;onDone&&onDone(settled);});
  if(mp.active&&mp.host){authoritativeModalData={kind:"debt",playerId:p.id,amount:owed,creditorId,reason};mpPublishSnapshot(true);}
}

/* A player who closes their tab is removed from play, not made bankrupt, and
   their property returns to the bank; if only one player is left, they win.
   Only the host acts on this. It follows the room roster on a short delay
   rather than the presence leave event, so a reload does not count as leaving.
   `left` stays separate from `bankrupt` so a returning player is not mistaken
   for an eliminated one. */
const MP_EXIT_GRACE_MS=4000;
let mpExitTimer=null;
/* The explicit "leave" message: presence has already dropped the client by the
   time this arrives, but presence alone cannot be trusted, so the leaver is
   taken out of play directly instead of waiting for the roster sweep. */
function mpDropLeaverNow(clientId){
  if(!clientId)return;
  const p=players.find(x=>x&&x.mpClientId===clientId&&!x.left);
  if(!p)return;
  p.left=true;
  if(players[turn]===p){
    cancelFrames();clearMovingPiece();
    if(activeAuction){activeAuction.closed=true;auctionCancelTimers(activeAuction);activeAuction=null;}
    mpPendingDebt=null;mpPendingCard=null;clearModal();
  }
  TILES.forEach(t=>{if(t.owner===p.id){t.owner=null;t.houses=0;t.hotel=false;t.mortgaged=false;}});
  log(`${playerLabel(p)} left the game. Their property returns to the bank.`);
  showActionEvent("playerleft",p,{titleEn:"PLAYER LEFT",detailEn:`${playerLabel(p)} left the game.`,icon:"🚪",tone:"red",duration:2800});
  renderTokens();renderPlayers();
  if(maybeEndGame())return;
  if(!validTurn(currentPlayer()))nextTurn();
}
function mpReconcileRoster(){
  if(!mp.active||!mp.host||!mpGameRunning())return;
  const present=new Set(mpPresentClientIds());
  const gone=players.filter(p=>p&&p.mpClientId&&!p.left&&!present.has(String(p.mpClientId)));
  // A reload briefly drops a client from presence, so a client must be
  // missing from two consecutive sweeps (about 8s) before it counts as gone.
  if(!gone.length){if(mp.absentCounts)mp.absentCounts.clear();return;}
  const counts=mp.absentCounts||(mp.absentCounts=new Map());
  // Only consecutive absences count. A client that reappears resets its
  // counter, while each still-absent client advances once per roster sweep.
  present.forEach(id=>counts.delete(id));
  const confirmed=[];
  gone.forEach(p=>{
    const id=String(p.mpClientId);
    const n=(counts.get(id)||0)+1;
    counts.set(id,n);
    if(n>=2)confirmed.push(p);
  });
  confirmed.forEach(p=>mpDropLeaverNow(p.mpClientId));
  confirmed.forEach(p=>counts.delete(String(p.mpClientId)));
  if(!confirmed.length){
    // The first sweep runs after the grace delay. Keep checking while any
    // client is still absent so the second consecutive sample can confirm it.
    if(gone.length)mpScheduleRosterCheck();
    return;
  }
  renderTokens();renderPlayers();
  // Publish before deciding the winner: the snapshot is what tells the
  // remaining clients the player is gone, and it carries the turn the winner
  // screen is about to be read against.
  mpPublishSnapshot(true);
  if(maybeEndGame())return;
  // The turn may have belonged to somebody who just left.
  if(!validTurn(currentPlayer()))nextTurn();
}
function mpScheduleRosterCheck(){
  if(mpExitTimer)clearTimeout(mpExitTimer);
  mpExitTimer=setTimeout(()=>{mpExitTimer=null;try{mpReconcileRoster();}catch(err){try{console.warn("CAPITAL roster reconcile failed",err);}catch(_){}}},MP_EXIT_GRACE_MS);
}
function maybeEndGame(){
  const a=alive();
  if(a.length<=1){showGameOver(a[0]||null);mpServerGameFinished();return true;}
  // Single player: once the human is bankrupt there is nobody left to play for,
  // so end the game with the richest remaining bot as the winner.
  if(!mp.active&&players.some(p=>p&&p.human)&&!a.some(p=>p.human)){
    showGameOver([...a].sort((x,y)=>(y.money||0)-(x.money||0))[0]||null);return true;
  }
  return false;
}

/* The finished board is kept on purpose: someone who reloads on the results
   screen should see the result, not an empty lobby. Only the host writes it.
   The row is dropped later, when the room empties out. */
function mpServerGameFinished(){
  if(!mp.active||!mp.host)return;
  setTimeout(()=>{try{mpServerFlushSave(mpSnapshot());}catch(_){}},700);
}
/* A room nobody is in any more is dead weight on the server. Called by the host
   when the last member leaves. */
function mpServerDropIfEmpty(){
  if(!mp.active||!mp.host)return;
  const remaining=mpMembersSorted().filter(m=>m.clientId!==mp.clientId);
  if(remaining.length>0)return;
  mpServerCancelSave();
  mpServerClearState();
}
