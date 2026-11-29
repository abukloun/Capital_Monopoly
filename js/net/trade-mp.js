"use strict";
/* ---------- Multiplayer trading (human-to-human, host-authoritative) ---------- */
let mpLastTradeId=null;
function mpTradeTiles(ids){return (Array.isArray(ids)?ids:[]).map(id=>TILES[Number(id)]).filter(t=>t&&["prop","station","util"].includes(t.type));}
/* Rendering for the two passive offer screens (sent and received). The trade
   builder has its own controls; these only have to present a deal that already
   exists, so they are built as read-only rows with a value comparison rather
   than as editable lists.

   `flip` is what the recipient sees: what the sender gives is what they get,
   and the other way round. Getting this backwards would show a player their
   own offer as if it were the other player's, which is the one thing this
   screen must never do. */
function tradeOfferHtml(opts){
  const en=lang==="en";
  const rows=(tiles,cash)=>{
    const items=(tiles||[]).map((t,i)=>{
      // Airport and utility tiles have no colour group, so the swatch falls
      // back to the neutral the board itself uses for them.
      const color=(t&&t.group&&GROUP_COLORS[t.group])||"#8d9aad";
      const label=tileLabel(t);
      const extra=t.type==="prop"?(t.hotel?"hotel":(t.houses||0)>0?(`${t.houses} houses`):("no buildings")):"";
      return `<div class="cto-item" style="animation-delay:${(i*45)}ms"><i class="cto-swatch" style="background:${escapeHtml(color)}"></i><span>${escapeHtml(label)}${extra?`<em style="display:block;font-style:normal;font-size:10.5px;opacity:.62">${escapeHtml(extra)}</em>`:""}</span></div>`;
    }).join("");
    const cashRow=cash?`<div class="cto-item cash" style="animation-delay:${(tiles||[]).length*45}ms">💵 <span>${"Cash"}</span><b>$${Math.max(0,Number(cash)||0)}</b></div>`:"";
    return items+cashRow;
  };
  const left=rows(opts.leftTiles,opts.leftCash)||"";
  const right=rows(opts.rightTiles,opts.rightCash)||"";
  const balance=Number(opts.balance)||0;
  const tone=Math.abs(balance)<=4?"even":balance>0?"favor":"tilt";
  const verdict=Math.abs(balance)<=4
    ?("Even deal")
    :balance>0
      ?(`You come out ahead by $${balance}`)
      :(`You give up $${Math.abs(balance)} extra`);
  const buttons=opts.actions||"";
  return `<div class="modal-bg"><div class="modal capital-trade-modal capital-trade-offer" role="dialog" aria-modal="true">
    <div class="cto-hero">
      <div class="cto-avatar">${opts.avatar||"🤝"}</div>
      <div class="cto-hero-text"><h3>${opts.title}</h3><p>${opts.subtitle}</p></div>
    </div>
    <div class="cto-scroll">
      <div class="cto-flow">
        <section class="cto-side give"><h4>${opts.leftLabel}</h4><div class="cto-rows">${left||`<div class="cto-nothing">${"Nothing"}</div>`}</div><div class="cto-spacer"></div></section>
        <div class="cto-arrow" aria-hidden="true">⇄</div>
        <section class="cto-side get"><h4>${opts.rightLabel}</h4><div class="cto-rows">${right||`<div class="cto-nothing">${"Nothing"}</div>`}</div><div class="cto-spacer"></div></section>
      </div>
      <div class="cto-balance"><span>${"Net result"}</span><strong class="${tone}">${verdict}</strong></div>
      ${opts.waiting?`<div class="cto-waiting"><span class="cto-dots" aria-hidden="true"><i></i><i></i><i></i></span>${opts.waiting}</div>`:""}
    </div>
    <div class="modal-btns">${buttons}</div>
  </div></div>`;
}
/* Net cash swing for the receiving player, so the balance line means something. */
function tradeOfferValue(tiles,cash){
  let sum=Number(cash)||0;
  (tiles||[]).forEach(t=>{
    if(!t)return;
    if(t.type==="prop"){sum+=(Number(t.price)||0)+(t.hotel||t.houses||0)*60;}
    else if(t.type==="station"){sum+=Number(t.price)||200;}
    else sum+=Number(t.price)||150;
  });
  return sum;
}
function openMpTradeModal(){
  const me=mpLocalPlayer();
  if(!me||me.bankrupt){toast("You are not in the game.","warn");return;}
  if(!canManageTurn()||modalOpen||!mpIsTurnLocal()){toast("Trading is available on your turn before ending it.","warn");return;}
  if(mpPendingTrade){toast("A trade offer is already pending.","warn");return;}
  const others=alive().filter(p=>p&&p.id!==me.id);
  if(!others.length){toast("No players available for trade.","warn");return;}
  const en=lang==="en";
  const deal={partner:others[0],give:new Set(),get:new Set(),cashGive:0,cashGet:0};
  const bg=openModal(`<div class="modal-bg"><div class="modal capital-trade-modal" role="dialog" aria-modal="true" aria-labelledby="ctTitle">
    <div class="ct-head"><h3 id="ctTitle">🤝 ${T("trade")} · MP</h3><button type="button" class="ct-x" id="tradeClose" aria-label="${T("close")}">✕</button></div>
    <div class="ct-bots" role="tablist" aria-label="${"Trade partner"}"></div>
    <div class="ct-cols">
      <section class="ct-col"><h4>${"You give"}</h4><div class="ct-list" id="ctGive"></div>
        <label class="ct-cash"><span>${"Cash"}</span><input id="ctCashIn" type="number" min="0" step="10" value="0" inputmode="numeric"><small id="ctCashInMax"></small></label></section>
      <section class="ct-col"><h4 id="ctGetTitle"></h4><div class="ct-list" id="ctGet"></div>
        <label class="ct-cash"><span>${"Cash"}</span><input id="ctCashOut" type="number" min="0" step="10" value="0" inputmode="numeric"><small id="ctCashOutMax"></small></label></section>
    </div>
    <div class="ct-meter"><div class="ct-bar"><i id="ctBar"></i></div><div class="ct-verdict" id="ctVerdict" aria-live="polite"></div></div>
    <div class="modal-btns ct-actions"><button class="btn yes" type="button" id="tradeOffer">💱 ${"Offer trade"}</button></div>
  </div></div>`,"trade");
  if(!bg)return;
  const $=s=>bg.querySelector(s);
  const clampCash=(v,max)=>Math.max(0,Math.min(max,Math.floor((Number(v)||0)/10)*10));
  function renderBots(){
    $(".ct-bots").innerHTML=others.map(b=>`<button type="button" role="tab" class="ct-bot${b===deal.partner?" sel":""}" aria-selected="${b===deal.partner}" data-bot="${b.id}"><span class="player-mini-piece" style="--piece-color:${b.color}"><span class="mini-head"></span><span class="mini-body"></span></span><span class="ct-bot-name">${escapeHtml(playerLabel(b))}</span><span class="ct-bot-money">$${Math.floor(b.money).toLocaleString("en-US")}</span></button>`).join("");
  }
  function renderLists(){
    const mine=TILES.filter(t=>t.owner===me.id&&isTradable(t));
    const theirs=TILES.filter(t=>t.owner===deal.partner.id&&isTradable(t));
    $("#ctGive").innerHTML=mine.map(t=>tradePropCard(t,deal.give.has(t.id))).join("")||`<div class="ct-empty">${"No tradable properties"}</div>`;
    $("#ctGet").innerHTML=theirs.map(t=>tradePropCard(t,deal.get.has(t.id))).join("")||`<div class="ct-empty">${"No tradable properties"}</div>`;
    $("#ctGetTitle").textContent=`You get from ${playerLabel(deal.partner)}`;
    $("#ctCashIn").max=String(Math.floor(me.money));$("#ctCashOut").max=String(Math.floor(deal.partner.money));
    $("#ctCashInMax").textContent=`${"max"} $${Math.floor(me.money).toLocaleString("en-US")}`;
    $("#ctCashOutMax").textContent=`${"max"} $${Math.floor(deal.partner.money).toLocaleString("en-US")}`;
  }
  function renderMeter(){
    const empty=!deal.give.size&&!deal.get.size&&!deal.cashGive&&!deal.cashGet;
    const bar=$("#ctBar"),v=$("#ctVerdict");
    bar.style.width=empty?"0%":"100%";bar.className=empty?"":"close";
    v.className="ct-verdict "+(empty?"":"close");
    v.textContent=empty?("Pick what you give and what you want in return."):(`Offer to ${playerLabel(deal.partner)} — they decide.`);
    $("#tradeOffer").disabled=empty;
  }
  function renderAll(){renderBots();renderLists();renderMeter();}
  $(".ct-bots").addEventListener("click",e=>{const b=e.target.closest(".ct-bot");if(!b)return;const np=players[Number(b.dataset.bot)];if(!np||np===deal.partner)return;deal.partner=np;deal.get.clear();deal.cashGet=0;$("#ctCashOut").value="0";renderAll();});
  const toggle=(set,e)=>{const b=e.target.closest(".ct-prop");if(!b)return;const id=Number(b.dataset.tile);set.has(id)?set.delete(id):set.add(id);renderLists();renderMeter();};
  $("#ctGive").addEventListener("click",e=>toggle(deal.give,e));
  $("#ctGet").addEventListener("click",e=>toggle(deal.get,e));
  $("#ctCashIn").addEventListener("input",e=>{deal.cashGive=clampCash(e.target.value,me.money);renderMeter();});
  $("#ctCashOut").addEventListener("input",e=>{deal.cashGet=clampCash(e.target.value,deal.partner.money);renderMeter();});
  $("#ctCashIn").addEventListener("change",e=>{e.target.value=String(deal.cashGive);});
  $("#ctCashOut").addEventListener("change",e=>{e.target.value=String(deal.cashGet);});
  $("#tradeClose").onclick=()=>clearModal();
  bg.onclick=e=>{if(e.target===bg)clearModal();};
  $("#tradeOffer").onclick=()=>{
    const payload={type:"tradeOffer",toPlayerId:deal.partner.id,giveTileIds:[...deal.give],getTileIds:[...deal.get],cashGive:deal.cashGive,cashGet:deal.cashGet};
    if(mp.host){
      mpExecuteAction({playerId:mp.clientId,action:payload});
      if(mpPendingTrade)syncMpTradeModal(true);
    }else{
      if(mpProxyAction(payload))toast("Offer sent. Waiting for response.","trade");
      clearModal();
    }
  };
  renderAll();
}
function syncMpTradeModal(forceHost=false){
  const tr=mpPendingTrade;
  const me=mpLocalPlayer();
  if(!mp.active||!tr||!me){
    if(modalKind==="trade"&&!mp.active){clearModal();}
    else if(!tr&&modalKind==="trade"&&!mp.host){modalRoot.innerHTML="";modalOpen=false;modalKind=null;mpLastTradeId=null;updateBadge();}
    else if(!tr&&modalKind==="trade"&&mp.host&&!forceHost){modalRoot.innerHTML="";modalOpen=false;modalKind=null;mpLastTradeId=null;updateBadge();}
    return;
  }
  const isFrom=me.id===tr.fromPlayerId;
  const isTo=me.id===tr.toPlayerId;
  if(!isFrom&&!isTo){
    if(modalKind==="trade"){modalRoot.innerHTML="";modalOpen=false;modalKind=null;mpLastTradeId=null;updateBadge();}
    return;
  }
  if(mpLastTradeId===tr.id&&modalKind==="trade"&&modalOpen)return;
  mpLastTradeId=tr.id;
  const from=players[tr.fromPlayerId],to=players[tr.toPlayerId];
  if(!from||!to){return;}
  const en=lang==="en";
  if(isFrom){
    modalRoot.innerHTML=tradeOfferHtml({
      avatar:"🤝",
      title:"Offer sent",
      subtitle:`Sent to ${playerLabel(to)}`,
      leftLabel:"You give",
      rightLabel:"You get",
      leftTiles:mpTradeTiles(tr.giveTileIds),leftCash:tr.cashGive,
      rightTiles:mpTradeTiles(tr.getTileIds),rightCash:tr.cashGet,
      // From the sender's side, what they receive is the upside.
      balance:tradeOfferValue(mpTradeTiles(tr.getTileIds),tr.cashGet)-tradeOfferValue(mpTradeTiles(tr.giveTileIds),tr.cashGive),
      waiting:"Waiting for their answer…",
      actions:`<button class="btn no" id="mpTradeCancel">${"Cancel offer"}</button>`
    });
    modalOpen=true;modalKind="trade";updateBadge();
    modalRoot.querySelector("#mpTradeCancel").onclick=()=>{
      if(mp.host){mpPendingTrade=null;mpLastTradeId=null;clearModal();mpPublishSnapshot(true);}
      else{mpProxyAction({type:"tradeCancel"});clearModal();mpLastTradeId=null;}
    };
    return;
  }
  if(isTo){
    // What the sender gives becomes what this player receives, and the rest is
    // the mirror image. Showing the sender's own view here would tell the
    // recipient they are giving away their own property.
    modalRoot.innerHTML=tradeOfferHtml({
      avatar:from?.color?`<i style="width:14px;height:14px;border-radius:50%;background:${escapeHtml(from.color)};display:block"></i>`:"🤝",
      title:`${playerLabel(from)} offers a trade`,
      subtitle:"Review what you would send and receive",
      leftLabel:"You give",
      rightLabel:"You get",
      leftTiles:mpTradeTiles(tr.getTileIds),leftCash:tr.cashGet,
      rightTiles:mpTradeTiles(tr.giveTileIds),rightCash:tr.cashGive,
      balance:tradeOfferValue(mpTradeTiles(tr.giveTileIds),tr.cashGive)-tradeOfferValue(mpTradeTiles(tr.getTileIds),tr.cashGet),
      actions:`<button class="btn no" id="mpTradeDecline">✕ ${"Decline"}</button><button class="btn yes" id="mpTradeAccept">✓ ${"Accept"}</button>`
    });
    modalOpen=true;modalKind="trade";updateBadge();
    modalRoot.querySelector("#mpTradeAccept").onclick=()=>{mpProxyAction({type:"tradeResponse",accept:true});if(mp.host)mpExecuteAction({playerId:mp.clientId,action:{type:"tradeResponse",accept:true}});};
    modalRoot.querySelector("#mpTradeDecline").onclick=()=>{mpProxyAction({type:"tradeResponse",accept:false});if(mp.host)mpExecuteAction({playerId:mp.clientId,action:{type:"tradeResponse",accept:false}});clearModal();mpLastTradeId=null;};
    return;
  }
}
let mpButtonsInstalled=false;
function mpInstallButtons(){
  if(mpButtonsInstalled)return;
  mpButtonsInstalled=true;

  const bind=()=>{
    const create=document.getElementById("btnMultiplayer");
    const join=document.getElementById("btnJoin");
    if(create)create.onclick=(e)=>{e.preventDefault();e.stopPropagation();mpCreate();};
    if(join)join.onclick=(e)=>{e.preventDefault();e.stopPropagation();mpJoin();};

    // Capture-phase fallback: another global handler cannot swallow these.
    document.addEventListener("click",(e)=>{
      const el=e.target?.closest?.("#btnMultiplayer,#btnJoin");
      if(!el)return;
      e.preventDefault();
      e.stopPropagation();
      if(el.id==="btnMultiplayer")mpCreate();
      else mpJoin();
    },true);
  };
  bind();
  setTimeout(bind,0);
  setTimeout(bind,250);
}
