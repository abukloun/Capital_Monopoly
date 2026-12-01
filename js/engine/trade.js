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
  
  const deal={bot:(bots.find(b=>TILES.some(t=>t.owner===b.id&&isTradable(t)))||bots[0]),give:new Set(),get:new Set(),cashIn:0,cashOut:0};
  const bg=openModal(`<div class="modal-bg"><div class="modal capital-trade-modal" role="dialog" aria-modal="true" aria-labelledby="ctTitle">
    <div class="ct-head"><h3 id="ctTitle">${T("trade")}</h3><button type="button" class="ct-x" id="tradeClose" aria-label="${T("close")}">✕</button></div>
    <div class="ct-bots" role="tablist" aria-label="${"Trade partner"}"></div>
    <div class="ct-cols">
      <section class="ct-col"><h4>${"You give"}</h4><div class="ct-list" id="ctGive"></div>
        <label class="ct-cash"><span>${"Cash"}</span><input id="ctCashIn" type="number" min="0" step="10" value="0" inputmode="numeric"><small id="ctCashInMax"></small></label></section>
      <section class="ct-col"><h4 id="ctGetTitle"></h4><div class="ct-list" id="ctGet"></div>
        <label class="ct-cash"><span>${"Cash"}</span><input id="ctCashOut" type="number" min="0" step="10" value="0" inputmode="numeric"><small id="ctCashOutMax"></small></label></section>
    </div>
    <div class="ct-meter"><div class="ct-bar"><i id="ctBar"></i></div><div class="ct-verdict" id="ctVerdict" aria-live="polite"></div></div>
    <div class="modal-btns ct-actions"><button class="btn no" type="button" id="ctFair">Make it fair</button><button class="btn yes" type="button" id="tradeOffer">Offer trade</button></div>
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
      :ev.accept?(`${name} will accept this deal.`)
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
  const me=(mp.active?mpLocalPlayer():players.find(p=>p.human))||players[0]||null;
  const humanWon=!!(winner&&me&&winner.id===me.id&&!winner.bankrupt);
  humanWon?SFX.win():SFX.lose();
  const winnerId=winner?.id;
  const ranked=[...players].sort((a,b)=>{
    if(a.id===winnerId)return -1;if(b.id===winnerId)return 1;
    if(!!a.bankrupt!==!!b.bankrupt)return a.bankrupt?1:-1;
    if(a.bankrupt&&b.bankrupt)return (b.outRound||0)-(a.outRound||0);
    return (b.money||0)-(a.money||0);
  });
  const humanRank=Math.max(1,(ranked.findIndex(p=>p.id===me?.id)+1)||ranked.length);
  const round=(Number(completedRounds)||0)+1;
  const owned=pl=>TILES.filter(t=>pl&&t.owner===pl.id&&["prop","station","util"].includes(t.type));
  const netWorth=pl=>!pl||pl.bankrupt?0:Math.max(0,pl.money||0)+owned(pl).reduce((n,t)=>n+(t.mortgaged?Math.round((t.price||0)/2):(t.price||0))+(t.hotel?5:(t.houses||0))*(HOUSE_COST[t.group]||0),0);
  const survived=pl=>Math.max(1,Math.min(round,pl.bankrupt?(pl.outRound||round):round));
  // The board's own token: a ball in the player's colour with two eyes.
  const avatar=(pl,large=false)=>`<span class="cap-token${large?" cap-token-lg":""}" style="--pc:${pl?.color||"#e7b34c"}" aria-hidden="true"></span>`;
  const money=n=>"$"+Math.max(0,Math.round(n)).toLocaleString("en-US");
  const count=(n,one,many)=>`${n} ${n===1?one:many}`;
  const winnerName=winner?escapeHtml(playerLabel(winner)):"Nobody";
  const winnerWorth=netWorth(winner);
  // The winner's best cards, drawn like the title screen's deeds: flag, city, price.
  const COUNTRY={"🇧🇷":"Brazil","🇺🇿":"Uzbekistan","🇹🇷":"Turkey","🇦🇪":"UAE","🇯🇵":"Japan","🇪🇸":"Spain","🇳🇱":"Netherlands","🇺🇸":"USA"};
  const flagImage=t=>{const f=document.querySelector(`#tile-${t.id} .city-flag`);const img=f?getComputedStyle(f).backgroundImage:"none";return img&&img!=="none"?img:"";};
  const deedKicker=t=>t.type==="station"?"Airport":t.type==="util"?"Utility":(COUNTRY[cityFlag(t.id)]||"City");
  const deedColor=t=>t.type==="prop"?(GROUP_UI[t.group]||"#7183ff"):t.type==="station"?"#9aa6bd":"#e4bd48";
  const deeds=owned(winner).sort((a,b)=>(b.price||0)-(a.price||0)).slice(0,5);
  const deedHtml=(t,i,n)=>{const img=flagImage(t);const mid=(n-1)/2;return `<div class="go-deed" style="--g:${deedColor(t)};--i:${i};--o:${i-mid}">${img?`<span class="go-deed-flag" style='background-image:${img}'></span>`:`<span class="go-deed-flag go-deed-flag-emoji">${escapeHtml(cityFlag(t.id)||(t.type==="station"?"✈":"⚡"))}</span>`}<span class="go-deed-kicker">${escapeHtml(deedKicker(t))}</span><strong>${escapeHtml(tileLabel(t))}</strong><b>${money(t.price||0)}</b></div>`;};
  const pips=n=>`<span class="go-face go-face-${n}">${"<i></i>".repeat(n)}</span>`;
  const die=(i)=>`<div class="go-die" style="--i:${i}"><div class="go-cube">${[1,6,3,4,2,5].map(n=>pips(n)).join("")}</div></div>`;
  const heroArt=humanWon
    ?(deeds.length?`<div class="go-deeds" aria-hidden="true">${deeds.map((t,i)=>deedHtml(t,i,deeds.length)).join("")}</div>`:`<div class="go-dice is-win" aria-hidden="true">${die(0)}${die(1)}</div>`)
    :`<div class="go-dice" aria-hidden="true">${die(0)}${die(1)}</div>`;
  const confetti=humanWon?`<div class="go-confetti" aria-hidden="true">${Array.from({length:42},(_,i)=>{const c=[...players.map(p=>p.color),"#f4c95d","#7183ff"].filter(Boolean);return `<i style="--x:${(Math.random()*100).toFixed(1)}%;--d:${(Math.random()*.9).toFixed(2)}s;--t:${(2.2+Math.random()*1.4).toFixed(2)}s;--s:${(Math.random()*360).toFixed(0)}deg;--w:${(Math.random()*120-60).toFixed(0)}px;background:${c[i%c.length]}"></i>`;}).join("")}</div>`:"";
  const title=humanWon?"Victory":(me?.bankrupt?"Bankrupt":"Game over");
  const kicker=`${humanWon?"Game complete":"Game over"} · Round ${round}`;
  const summary=humanWon
    ?`Every rival is bankrupt. The table is yours after ${round} ${round===1?"round":"rounds"}.`
    :`${winnerName} takes the table. You lasted ${survived(me||{})} of ${round} ${round===1?"round":"rounds"} and finish #${humanRank}.`;
  const row=(pl,i)=>{const isW=pl.id===winnerId;const r=survived(pl);const pct=Math.round(r/round*100);
    const status=isW?"Winner":pl.bankrupt?`Bankrupt · round ${r}`:"Still standing";
    return `<li class="go-row${isW?" is-winner":""}${pl.bankrupt?" is-out":""}${me&&pl.id===me.id?" is-me":""}" style="--c:${pl.color||"#7183ff"};--i:${i}"><span class="go-rank">${i+1}</span>${avatar(pl)}<span class="go-who"><strong>${escapeHtml(playerLabel(pl))}${me&&pl.id===me.id?' <em>You</em>':""}</strong><small>${status}</small></span><span class="go-worth">${pl.bankrupt?"$0":money(netWorth(pl))}</span><span class="go-bar" aria-label="${r} of ${round} rounds"><span style="--p:${pct}%">${isW?"winner":r}</span></span></li>`;};
  const rootClass=humanWon?"go-screen is-win":"go-screen is-lose";
  modalRoot.innerHTML=`<div class="modal-bg ${rootClass}" data-gameover-screen="1">${confetti}<div class="go-stage" role="dialog" aria-modal="true" aria-labelledby="goTitle">
<section class="go-hero">
${heroArt}
<p class="go-kicker">${kicker}</p>
<h2 class="go-title" id="goTitle">${title}</h2>
<p class="go-summary">${summary}</p>
<div class="go-winner">${avatar(winner,true)}<div><span>${humanWon?"Net worth":"Winner"}</span><strong>${humanWon?`<span class="go-count" data-to="${winnerWorth}">${money(winnerWorth)}</span>`:`${winnerName} · ${money(winnerWorth)}`}</strong><small>${count(owned(winner).length,"property","properties")} · ${count(owned(winner).reduce((n,t)=>n+(t.hotel?1:0),0),"hotel","hotels")} · ${count(owned(winner).reduce((n,t)=>n+(t.hotel?0:(t.houses||0)),0),"house","houses")}</small></div></div>
<div class="go-actions"><button class="btn yes go-btn" id="${humanWon?"goAgain":"goAgainDefeat"}" type="button">Play again</button><button class="btn no go-btn" id="${humanWon?"goMenu":"goMenuDefeat"}" type="button">Main menu</button></div>
</section>
<aside class="go-board" aria-label="Final standings">
<div class="go-board-head"><h3>Final standings</h3><span>Rounds survived</span></div>
<ol class="go-rows">${ranked.map(row).join("")}</ol>
</aside>
</div></div>`;
  const diceStage=modalRoot.querySelector(".go-dice");
  if(diceStage&&typeof cap3dEndScreenDice==="function")cap3dEndScreenDice(diceStage,humanWon?6:1,humanWon?6:1);
  const counter=modalRoot.querySelector(".go-count");
  if(counter&&!matchMedia("(prefers-reduced-motion: reduce)").matches){
    const to=Number(counter.dataset.to)||0,t0=performance.now(),dur=1400;
    const step=now=>{if(!counter.isConnected)return;const k=Math.min(1,(now-t0-500)/dur);counter.textContent=money(k<=0?0:to*(1-Math.pow(1-k,3)));if(k<1)requestAnimationFrame(step);};
    requestAnimationFrame(step);
  }
  const againButton=modalRoot.querySelector(humanWon?"#goAgain":"#goAgainDefeat");
  const menuButton=modalRoot.querySelector(humanWon?"#goMenu":"#goMenuDefeat");
  // A multiplayer room cannot be replayed locally: both buttons leave the room.
  if(againButton)againButton.onclick=()=>{if(mp.active){mpLeaveRoom();return;}clearModal();replayToSetup();};
  if(menuButton)menuButton.onclick=()=>{if(mp.active){mpLeaveRoom();return;}clearModal();resetState();gameWrap.style.display="none";setupScreen.style.display="none";menuScreen.style.display="flex";};
  updateBadge();
}
