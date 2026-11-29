"use strict";

// openTradeModal is a global function, so window.openTradeModal already exists.

/* ---------- Trading with bots ----------
   A bot accepts when what it receives is worth at least what it gives up,
   times its personality's appetite. The live meter in the trade window uses
   exactly the same evaluation, so "will accept" is a promise, not a guess. */
const TRADE_APPETITE={ANNA:1.1,MARK:1.15,IRINA:1.1,OLEG:.95,ELENA:1.2,TIMUR:1.1,SOFIA:1.1,VICTOR:1.0};
function tradeTileValue(bot,t){return botPropertyValue(bot,t)*(t.mortgaged?.55:1);}
function evaluateTrade(bot,getTiles,giveTiles,cashIn,cashOut){
  // getTiles/cashOut: what the bot hands over; giveTiles/cashIn: what the bot receives.
  const lose=getTiles.reduce((n,t)=>n+tradeTileValue(bot,t),0)+cashOut;
  const gain=giveTiles.reduce((n,t)=>n+tradeTileValue(bot,t)*.9,0)+cashIn;
  const need=lose*(TRADE_APPETITE[bot.personality]||1.1);
  const empty=!getTiles.length&&!giveTiles.length&&!cashIn&&!cashOut;
  return {gain,need,empty,accept:!empty&&cashOut<=bot.money&&gain>=need,missing:Math.max(0,Math.ceil((need-gain)/10)*10),ratio:need>0?gain/need:(gain>0?1:0)};
}
function tradePropCard(t,selected,note=""){
  const color=GROUP_UI[t.group]||(t.type==="station"?"#8391a7":"#a58bd6");
  return `<button type="button" class="ct-prop${selected?" sel":""}${t.mortgaged?" mortgaged":""}" data-tile="${t.id}" aria-pressed="${selected}"><span class="ct-swatch" style="background:${color}"></span><span class="ct-name">${escapeHtml(tileLabel(t))}${note?`<em>${escapeHtml(note)}</em>`:""}</span><span class="ct-price">${t.mortgaged?"🔒 ":""}$${t.price}</span></button>`;
}
function openTradeModal(){
  if(mp.active){openMpTradeModal();return;}
  if(!canManageTurn()||modalOpen||!players[0]?.human||currentPlayer()!==players[0]||players[0].bankrupt)return;
  const me=players[0],bots=alive().filter(p=>!p.human);
  if(!bots.length){toast(T("noBotProps"),"warn");return;}
  const en=lang==="en";
  const deal={bot:(bots.find(b=>TILES.some(t=>t.owner===b.id&&isTradable(t)))||bots[0]),give:new Set(),get:new Set(),cashIn:0,cashOut:0};
  const bg=openModal(`<div class="modal-bg"><div class="modal capital-trade-modal" role="dialog" aria-modal="true" aria-labelledby="ctTitle">
    <div class="ct-head"><h3 id="ctTitle">🤝 ${T("trade")}</h3><button type="button" class="ct-x" id="tradeClose" aria-label="${T("close")}">✕</button></div>
    <div class="ct-bots" role="tablist" aria-label="${"Trade partner"}"></div>
    <div class="ct-cols">
      <section class="ct-col"><h4>${"You give"}</h4><div class="ct-list" id="ctGive"></div>
        <label class="ct-cash"><span>${"Cash"}</span><input id="ctCashIn" type="number" min="0" step="10" value="0" inputmode="numeric"><small id="ctCashInMax"></small></label></section>
      <section class="ct-col"><h4 id="ctGetTitle"></h4><div class="ct-list" id="ctGet"></div>
        <label class="ct-cash"><span>${"Cash"}</span><input id="ctCashOut" type="number" min="0" step="10" value="0" inputmode="numeric"><small id="ctCashOutMax"></small></label></section>
    </div>
    <div class="ct-meter"><div class="ct-bar"><i id="ctBar"></i></div><div class="ct-verdict" id="ctVerdict" aria-live="polite"></div></div>
    <div class="modal-btns ct-actions"><button class="btn no" type="button" id="ctFair">⚖ ${"Make it fair"}</button><button class="btn yes" type="button" id="tradeOffer">💱 ${"Offer trade"}</button></div>
  </div></div>`,"trade");
  if(!bg)return;
  const $=s=>bg.querySelector(s);
  const clampCash=(v,max)=>Math.max(0,Math.min(max,Math.floor((Number(v)||0)/10)*10));
  const completes=t=>t.type==="prop"&&groupMissingFor(me.id,t)===1;
  function renderBots(){
    $(".ct-bots").innerHTML=bots.map(b=>`<button type="button" role="tab" class="ct-bot${b===deal.bot?" sel":""}" aria-selected="${b===deal.bot}" data-bot="${b.id}"><span class="player-mini-piece" style="--piece-color:${b.color}"><span class="mini-head"></span><span class="mini-body"></span></span><span class="ct-bot-name">${escapeHtml(playerLabel(b))}</span><span class="ct-bot-money">$${Math.floor(b.money).toLocaleString("en-US")}</span></button>`).join("");
  }
  function renderLists(){
    const mine=TILES.filter(t=>t.owner===me.id&&isTradable(t));
    const theirs=TILES.filter(t=>t.owner===deal.bot.id&&isTradable(t));
    $("#ctGive").innerHTML=mine.map(t=>tradePropCard(t,deal.give.has(t.id))).join("")||`<div class="ct-empty">${"No tradable properties"}</div>`;
    $("#ctGet").innerHTML=theirs.map(t=>tradePropCard(t,deal.get.has(t.id),completes(t)?("★ completes your set"):"")).join("")||`<div class="ct-empty">${"No tradable properties"}</div>`;
    $("#ctGetTitle").textContent=`You get from ${playerLabel(deal.bot)}`;
    $("#ctCashIn").max=String(Math.floor(me.money));$("#ctCashOut").max=String(Math.floor(deal.bot.money));
    $("#ctCashInMax").textContent=`${"max"} $${Math.floor(me.money).toLocaleString("en-US")}`;
    $("#ctCashOutMax").textContent=`${"max"} $${Math.floor(deal.bot.money).toLocaleString("en-US")}`;
  }
  function current(){
    const give=[...deal.give].map(i=>TILES[i]).filter(t=>t&&t.owner===me.id&&isTradable(t));
    const get=[...deal.get].map(i=>TILES[i]).filter(t=>t&&t.owner===deal.bot.id&&isTradable(t));
    return {give,get,ev:evaluateTrade(deal.bot,get,give,deal.cashIn,deal.cashOut)};
  }
  function renderMeter(){
    const {ev}=current(),name=playerLabel(deal.bot);
    const bar=$("#ctBar"),v=$("#ctVerdict");
    bar.style.width=`${Math.round(Math.min(1,ev.ratio)*100)}%`;
    const cls=ev.empty?"":ev.accept?"good":ev.ratio>=.8?"close":"bad";
    bar.className=cls;v.className="ct-verdict "+cls;
    v.textContent=ev.empty?("Pick what you give and what you want in return.")
      :ev.accept?(`✓ ${name} will accept this deal.`)
      :ev.ratio>=.8?(`Almost — add $${ev.missing} to seal it.`)
      :(`${name} won't accept — add $${ev.missing} or offer more.`);
    $("#tradeOffer").disabled=ev.empty;
    $("#ctFair").disabled=ev.empty||ev.accept;
  }
  function renderAll(){renderBots();renderLists();renderMeter();}
  $(".ct-bots").addEventListener("click",e=>{const b=e.target.closest(".ct-bot");if(!b)return;const bot=players[Number(b.dataset.bot)];if(!bot||bot===deal.bot)return;deal.bot=bot;deal.get.clear();deal.cashOut=0;$("#ctCashOut").value="0";renderAll();});
  const toggle=(set,e)=>{const b=e.target.closest(".ct-prop");if(!b)return;const id=Number(b.dataset.tile);set.has(id)?set.delete(id):set.add(id);renderLists();renderMeter();};
  $("#ctGive").addEventListener("click",e=>toggle(deal.give,e));
  $("#ctGet").addEventListener("click",e=>toggle(deal.get,e));
  $("#ctCashIn").addEventListener("input",e=>{deal.cashIn=clampCash(e.target.value,me.money);renderMeter();});
  $("#ctCashOut").addEventListener("input",e=>{deal.cashOut=clampCash(e.target.value,deal.bot.money);renderMeter();});
  $("#ctCashIn").addEventListener("change",e=>{e.target.value=String(deal.cashIn);});
  $("#ctCashOut").addEventListener("change",e=>{e.target.value=String(deal.cashOut);});
  $("#ctFair").onclick=()=>{
    const {ev}=current();if(ev.accept||ev.empty)return;
    // Lower what we ask for first, then add our own cash.
    let missing=ev.missing;
    const cut=Math.min(deal.cashOut,Math.ceil(missing/10)*10);deal.cashOut-=cut;missing=Math.max(0,missing-cut);
    if(missing>0){
      if(deal.cashIn+missing>me.money){toast("You don't have enough cash for a fair offer — add a property.","warn");}
      deal.cashIn=clampCash(deal.cashIn+missing,me.money);
    }
    $("#ctCashIn").value=String(deal.cashIn);$("#ctCashOut").value=String(deal.cashOut);renderMeter();
  };
  $("#tradeClose").onclick=()=>clearModal();
  bg.onclick=e=>{if(e.target===bg)clearModal();};
  $("#tradeOffer").onclick=()=>{
    const {give,get,ev}=current();if(ev.empty)return;
    const bot=deal.bot;
    if(!ev.accept||me.money<deal.cashIn){
      log(`${playerLabel(bot)} declined the offer.`);
      const card=$(".capital-trade-modal");card.classList.remove("ct-shake");void card.offsetWidth;card.classList.add("ct-shake");
      return;
    }
    me.money-=deal.cashIn;bot.money+=deal.cashIn;bot.money-=deal.cashOut;me.money+=deal.cashOut;
    give.forEach(t=>{t.owner=bot.id;});get.forEach(t=>{t.owner=me.id;});
    playTradeSfx();
    log(`${playerLabel(me)} made a trade with ${playerLabel(bot)}.`);
    const got=get.map(t=>tileLabel(t)).join(", ");
    showActionEvent("trade",me,{titleEn:"TRADE COMPLETED",detailEn:got?`Received ${got}`:`With ${playerLabel(bot)}`,amount:deal.cashOut-deal.cashIn||null,icon:"🤝",tone:"blue",duration:1400});
    clearModal();renderPlayers();renderTokens();saveGame();
  };
  renderAll();
}

function showGameOver(winner){
  setState(STATES.GAME_OVER);modalOpen=true;modalKind="gameover";cancelBotTimers();cancelFrames();clearActionEventQueue();
  mpPendingTrade=null;mpLastTradeId=null;
  pausedByUser=false;syncPause();renderPauseUI();
  if(!mp.active)clearSave();
  const isEn=lang==="en";
  const me=(mp.active?mpLocalPlayer():players.find(p=>p.human))||players[0]||null;
  const humanWon=!!(winner&&me&&winner.id===me.id&&!winner.bankrupt);
  humanWon?SFX.win():SFX.lose();
  const winnerId=winner?.id;
  const ranked=[...players].sort((a,b)=>{
    if(a.id===winnerId)return -1;if(b.id===winnerId)return 1;
    if(!!a.bankrupt!==!!b.bankrupt)return a.bankrupt?1:-1;
    return (b.money||0)-(a.money||0);
  });
  const humanRank=Math.max(1,(ranked.findIndex(p=>p.id===me?.id)+1)||ranked.length);
  const propsOf=pl=>TILES.filter(t=>t.owner===pl.id&&["prop","station","util"].includes(t.type)).length;
  const buildingsOf=pl=>TILES.filter(t=>t.owner===pl.id).reduce((n,t)=>n+(t.hotel?5:(t.houses||0)),0);
  const winnerProps=winner?propsOf(winner):0;
  const winnerBuildings=winner?buildingsOf(winner):0;
  const avatar=(pl,large=false)=>`<div class="capital-win-avatar${large?" capital-win-avatar-lg":""}" style="--piece-color:${pl?.color||"#f6c84e"}" aria-hidden="true"><span class="win-avatar-shadow"></span><span class="win-avatar-base"></span><span class="win-avatar-body"><i class="win-avatar-tie"></i><i class="win-avatar-arm left"></i><i class="win-avatar-arm right"></i></span><span class="win-avatar-head"><i class="win-avatar-hair"></i><i class="win-avatar-eye left"></i><i class="win-avatar-eye right"></i></span></div>`;
  const renderStanding=(pl,i)=>`<div class="capital-win-standing${pl.id===winnerId?" is-winner":""}${pl.bankrupt?" is-bankrupt":""}${pl.human?" is-human":""}"><div class="capital-win-place">${pl.id===winnerId?"🏆":`#${i+1}`}</div>${avatar(pl)}<div class="capital-win-player-info"><strong>${escapeHtml(playerLabel(pl))}</strong>${pl.bankrupt?`<span class="win-bankrupt">${"Bankrupt"}</span>`:`<span>${propsOf(pl)} ${(propsOf(pl)===1?"property":"properties")}</span>`}</div><div class="capital-win-money">$${Math.max(0,pl.money)}</div></div>`;
  const allRows=ranked.map((pl,i)=>renderStanding(pl,i)).join("");
  const winnerText=winner?escapeHtml(playerLabel(winner)):("No winner");
  const victoryTitle="VICTORY!";
  const defeatTitle="YOU LOST";
  const completeLabel="GAME COMPLETE";
  const victorySummary="The empire is yours.";
  const defeatSummary="Your empire has fallen. The game is over.";
  const againLabel="Play again";
  const menuLabel="Main menu";
  const standingsLabel="FINAL STANDINGS";
  const propsLabel="Properties";
  const buildingsLabel="Buildings";
  const humanRankLabel="Your final place";
  const humanStatus=me?.bankrupt?("Bankrupt"):("Eliminated");
  const winnerCaption="Winner";
  const rankCaption="Your final place";
  const rootClass=humanWon?"capital-win-bg":"capital-defeat-bg capital-defeat-v2-bg";
  const modalClass=humanWon?"capital-win-modal capital-win-modal-v2":"capital-win-modal capital-win-modal-v2 capital-defeat-modal-v2";
  const title=humanWon?victoryTitle:defeatTitle;
  const summary=humanWon?victorySummary:defeatSummary;
  const icon=humanWon?"🏆":"✦";
  const badge=humanWon?"01":"—";
  modalRoot.innerHTML=`<div class="modal-bg ${rootClass}" data-gameover-screen="1"><div class="modal ${modalClass}" role="dialog" aria-label="${escapeHtml(title)}"><div class="capital-win-glow"></div><div class="capital-win-sparkles" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="capital-win-topline"><span>${completeLabel}</span><b>${badge}</b></div><div class="capital-win-trophy capital-gameover-icon" aria-hidden="true">${icon}</div><div class="capital-win-kicker">${title}</div><div class="capital-win-summary">${summary}</div><div class="capital-win-hero ${humanWon?"":"capital-defeat-hero"}"><div class="capital-win-hero-avatar">${avatar(winner,true)}</div><div class="capital-win-hero-copy"><span>${winnerCaption}</span><strong>${winnerText}</strong><small>${winner?`${propsLabel}: <b>${winnerProps}</b> · ${buildingsLabel}: <b>${winnerBuildings}</b> · <b>$${Math.max(0,winner.money)}</b>`:""}</small></div></div>${humanWon?"":`<div class="capital-defeat-rank-v2"><span>${rankCaption}</span><strong>#${humanRank}</strong><em>${humanStatus}</em></div>`}<div class="capital-win-section-head"><span>${standingsLabel}</span><i></i></div><div class="capital-win-standings-scroll" aria-label="${"Final standings"}">${allRows}</div><div class="modal-btns capital-win-actions"><button class="btn yes" id="${humanWon?"goAgain":"goAgainDefeat"}">↻ ${againLabel}</button><button class="btn no" id="${humanWon?"goMenu":"goMenuDefeat"}">⌂ ${menuLabel}</button></div></div></div>`;
  const againButton=modalRoot.querySelector(humanWon?"#goAgain":"#goAgainDefeat");
  const menuButton=modalRoot.querySelector(humanWon?"#goMenu":"#goMenuDefeat");
  // A multiplayer room cannot be replayed locally: both buttons leave the room.
  if(againButton)againButton.onclick=()=>{if(mp.active){mpLeaveRoom();return;}clearModal();replayToSetup();};
  if(menuButton)menuButton.onclick=()=>{if(mp.active){mpLeaveRoom();return;}clearModal();resetState();gameWrap.style.display="none";setupScreen.style.display="none";menuScreen.style.display="flex";};
  updateBadge();
}
