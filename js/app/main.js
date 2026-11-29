"use strict";

/* ---------- Developer / admin tools ---------- */
function devSelectedPlayer(){
  const id=Number(document.getElementById("devPlayer")?.value);
  return players.find(p=>p&&p.id===id)||players[0]||null;
}
function devStatus(msg){const el=document.getElementById("devStatus");if(el)el.textContent=msg||"";}
function refreshDevPlayers(){
  const sel=document.getElementById("devPlayer");if(!sel)return;
  const signature=players.map(p=>p?[p.id,p.name,p.money,p.human,p.bankrupt].join("|"):"").join(";");
  if(sel.dataset.playersSig===signature)return;
  sel.dataset.playersSig=signature;
  const prev=sel.value;sel.innerHTML="";
  players.forEach(p=>{if(!p)return;const o=document.createElement("option");o.value=p.id;o.textContent=`${p.human?"👤":"🤖"} ${playerLabel(p)} — $${Math.max(0,Math.floor(p.money))}${p.bankrupt?` · ${lang==="en"?"bankrupt":"банкрот"}`:""}`;sel.appendChild(o);});
  if(players.some(p=>String(p.id)===prev))sel.value=prev;else if(players[0])sel.value=String(players[0].id);
}
function devRefresh(){refreshDevPlayers();renderPlayers();renderTokens();updateBadge();}
function mpDevIsGuest(){return mp.active&&!mp.host;}
function devChangeMoney(delta,setExact=false){
  if(devBlocked())return false;
  if(state===STATES.GAME_OVER){devStatus("Игра уже завершена.");return;}
  const p=devSelectedPlayer();if(!p){devStatus("Нет игрока.");return;}
  if(mpDevIsGuest()){
    const amt=setExact?Math.max(0,Number(document.getElementById("devAmount")?.value)||0):delta;
    mpProxyAction({type:"devMoney",targetId:p.id,delta:setExact?(amt-p.money):amt});
    devStatus(lang==="en"?"DEV sent to host…":"DEV отправлен хосту…");
    return;
  }
  const amount=Math.max(0,Number(document.getElementById("devAmount")?.value)||0);
  p.money=setExact?amount:Math.max(0,p.money+delta);
  if(setExact&&amount<=0){p.money=0;}
  if(p.money>0&&p.bankrupt){p.bankrupt=false;}
  if(p.money>0)log(`DEV: ${playerLabel(p)} → $${Math.floor(p.money)}.`);
  else log(`DEV: ${playerLabel(p)} → $0.`);
  devRefresh();saveGame();
  if(mp.active&&mp.host)mpPublishSnapshot(true);
  devStatus(`${playerLabel(p)}: $${Math.floor(p.money)}`);
}
function devZero(){
  if(devBlocked())return false;
  const p=devSelectedPlayer();if(!p)return;
  if(mpDevIsGuest()){mpProxyAction({type:"devZero",targetId:p.id});devStatus(lang==="en"?"DEV sent to host…":"DEV отправлен хосту…");return;}
  p.money=0;
  if(mp.active){checkBankrupt(p,null);}
  else if(p.human){p.bankrupt=true;log(`DEV: ${playerLabel(p)} обанкрочен.`);}
  else{checkBankrupt(p,null);}
  devRefresh();saveGame();
  if(mp.active&&mp.host)mpPublishSnapshot(true);
  if(maybeEndGame())return;
  devStatus(`${playerLabel(p)}: $0`);
}
function devLose(){
  if(devBlocked())return false;
  if(!players.length){devStatus("Сначала начни игру.");return;}
  const me=devSelectedPlayer()||mpLocalPlayer()||players.find(p=>p.human)||players[0];
  if(mpDevIsGuest()){mpProxyAction({type:"devLose",targetId:me?.id});devStatus(lang==="en"?"DEV sent to host…":"DEV отправлен хосту…");return;}
  const winner=mp.active?(players.find(x=>x&&!x.bankrupt&&x.id!==me.id)||null):(players.find(p=>!p.human&&!p.bankrupt)||players.find(p=>p.id!==me.id&&!p.bankrupt));
  if(!me||!winner){devStatus(mp.active?(lang==="en"?"Need another player.":"Нужен другой игрок."):(lang==="en"?"Need at least one bot.":"Нужен хотя бы один бот."));return;}
  cancelFrames();cancelBotTimers();runId++;
  players.forEach(p=>{
    if(!p)return;
    if(p.id===me.id){p.bankrupt=true;p.money=0;}
    else if(p.id!==winner.id){p.bankrupt=true;p.money=0;TILES.forEach(t=>{if(t.owner===p.id){t.owner=null;t.houses=0;t.hotel=false;t.mortgaged=false;}});}
  });
  winner.bankrupt=false;
  renderTokens();renderPlayers();
  if(mp.active&&mp.host)mpPublishSnapshot(true);
  showGameOver(winner);
  devStatus(`${playerLabel(me)} проиграл. ${playerLabel(winner)} победил.`);
}
function devWin(){
  if(devBlocked())return false;
  if(!players.length){devStatus("Сначала начни игру.");return;}
  const winner=devSelectedPlayer()||mpLocalPlayer()||players.find(p=>p.human&&!p.bankrupt)||players[0];
  if(mpDevIsGuest()){mpProxyAction({type:"devWin",targetId:winner?.id});devStatus(lang==="en"?"DEV sent to host…":"DEV отправлен хосту…");return;}
  if(!winner){devStatus("Игрок не найден.");return;}
  cancelFrames();cancelBotTimers();runId++;
  players.forEach(p=>{if(p&&p.id!==winner.id){p.bankrupt=true;p.money=0;TILES.forEach(t=>{if(t.owner===p.id){t.owner=null;t.houses=0;t.hotel=false;t.mortgaged=false;}});}});
  winner.bankrupt=false;winner.money=Math.max(0,winner.money);
  renderTokens();renderPlayers();saveGame();
  if(mp.active&&mp.host)mpPublishSnapshot(true);
  showGameOver(winner);devStatus(`${playerLabel(winner)} победил.`);
}
function devTakeProperties(){
  if(devBlocked())return false;
  const me=devSelectedPlayer()||mpLocalPlayer()||players.find(p=>p.human)||players[0];if(!me){devStatus("Сначала начни игру.");return;}
  if(mpDevIsGuest()){mpProxyAction({type:"devTakeProps",targetId:me.id});devStatus(lang==="en"?"DEV sent to host…":"DEV отправлен хосту…");return;}
  let count=0;
  TILES.forEach(t=>{if(["prop","station","util"].includes(t.type)&&t.owner!=null&&t.owner!==me.id){t.owner=me.id;count++;}});
  renderTokens();renderPlayers();saveGame();
  if(mp.active&&mp.host)mpPublishSnapshot(true);
  devStatus(`Передано недвижимости: ${count}`);log(`DEV: вся недвижимость передана ${playerLabel(me)}.`);
}
function devSetDice(a,b){
  if(devBlocked())return false;
  const fromArgs=arguments.length>=2;
  const va=fromArgs?Number(a):Number(document.getElementById("devD1")?.value);
  const vb=fromArgs?Number(b):Number(document.getElementById("devD2")?.value);
  if(!(va>=1&&va<=6&&vb>=1&&vb<=6)){devDiceOverride=null;devStatus("Выбери оба кубика.");return;}
  if(mpDevIsGuest()){mpProxyAction({type:"devDice",d1:va,d2:vb});devStatus(lang==="en"?"DEV dice sent to host…":"Кубики отправлены хосту…");return;}
  devDiceOverride=[va,vb];devStatus(`Следующий бросок: ${va}+${vb}=${va+vb}`);
}
function devTogglePanel(){
  toggleDevWithPassword();
  return !!document.getElementById("capitalDevPanel");
}
window.devTogglePanel=devTogglePanel;
/* Developer tools change money, dice and the winner, so they only exist where
   nobody else is affected: a copy of the game opened from disk or from a local
   server, and never in a multiplayer room. A password written in the page
   protected nothing, since anyone could read it in the source. */
function devAllowedHere(){
  try{return location.protocol==="file:"||["localhost","127.0.0.1","[::1]","::1"].includes(location.hostname);}catch(_){return false;}
}
function devBlocked(){
  if(!devAllowedHere())return true;
  if(mp.active){devStatus("Developer tools are disabled in multiplayer.");return true;}
  return false;
}
function toggleDevWithPassword(){
  const panel=document.getElementById("capitalDevPanel");if(!panel)return;
  if(!devAllowedHere())return;
  if(mp.active&&!panel.classList.contains("open")){toast("Developer tools are disabled in multiplayer.","warn");return;}
  panel.classList.toggle("open");refreshDevPlayers();
}
function initDevPanel(){
  const root=document.getElementById("capitalDevRoot"),panel=document.getElementById("capitalDevPanel"),toggle=document.getElementById("capitalDevToggle");if(!root||!panel||!toggle)return;
  if(!devAllowedHere()){root.remove();return;}
  toggle.onclick=toggleDevWithPassword;
  const close=document.getElementById("devClose");if(close)close.onclick=()=>panel.classList.remove("open");
  const add=document.getElementById("devAdd");if(add)add.onclick=()=>devChangeMoney(Number(document.getElementById("devAmount")?.value)||0);
  const sub=document.getElementById("devSubtract");if(sub)sub.onclick=()=>devChangeMoney(-(Number(document.getElementById("devAmount")?.value)||0));
  const ten=document.getElementById("dev10k");if(ten)ten.onclick=()=>devChangeMoney(10000);
  const zero=document.getElementById("devZero");if(zero)zero.onclick=devZero;
  const win=document.getElementById("devWin");if(win)win.onclick=devWin;
  const lose=document.getElementById("devLose");if(lose)lose.onclick=devLose;
  const props=document.getElementById("devProps");if(props)props.onclick=devTakeProperties;
  const dice=document.getElementById("devDice");if(dice)dice.onclick=devSetDice;
  refreshDevPlayers();
}
window.devPanel={refresh:devRefresh,win:devWin,add:(n)=>devChangeMoney(Number(n)||0),takeProperties:devTakeProperties,setDice:(a,b)=>devSetDice(a,b)};
window.devAddMoney = function(amount){ return devChangeMoney(Number(amount)||0); };
window.devSubtractMoney = function(amount){ return devChangeMoney(-(Number(amount)||0)); };
window.devSetMoney = function(amount){ return devChangeMoney(0,true); };
window.devSetZero = devZero;
window.devWin = devWin;
window.devLose = devLose;
window.devTakeProperties = devTakeProperties;
// devSetDice is a global function, so window.devSetDice already exists.

document.addEventListener("keydown",e=>{
  const key=e.key;
  // Never hijack typing in text fields.
  const el=e.target;
  if(el&&(el.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)))return;
  // Esc closes informational windows (never decisions like buy/auction/jail).
  if(key==="Escape"){
    if(howModalRoot?.innerHTML){howModalRoot.innerHTML="";return;}
    if(modalOpen&&(modalKind==="property"||modalKind==="trade")){
      if(mp.active&&mpPendingTrade&&modalKind==="trade"){
        const me=mpLocalPlayer();
        if(me&&me.id===mpPendingTrade.fromPlayerId){
          if(mp.host){mpPendingTrade=null;mpLastTradeId=null;clearModal();mpPublishSnapshot(true);}
          else{mpProxyAction({type:"tradeCancel"});clearModal();mpLastTradeId=null;}
          return;
        }
        return;
      }
      clearModal();return;
    }
    const ms=document.getElementById("capitalMusicSettings");if(ms?.classList.contains("open")){toggleMusicSettings(false);return;}
  }
  // Space or R rolls the dice when it's your turn (Space on a focused button keeps its normal meaning).
  if((e.code==="Space"&&!el?.closest?.("button,a,[role=button]"))||(e.code==="KeyR"&&!e.ctrlKey&&!e.metaKey&&!e.altKey)){
    if(!pausedByUser&&gameWrap?.style.display==="block"&&rollBtn&&!rollBtn.disabled){e.preventDefault();window.rollDice();return;}
  }
  // P pauses/resumes (e.code works on any keyboard layout).
  if(e.code==="KeyP"&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&(pausedByUser||canUserPause())){e.preventDefault();toggleUserPause();return;}
  if(key==="ё"||key==="Ё"||key==="`"||key==="~"){e.preventDefault();toggleDevWithPassword();}
});

function bindHover(){
  document.querySelectorAll("#gameWrap .board > .tile").forEach(cell=>{
    if(cell.dataset.hoverBound)return;cell.dataset.hoverBound="1";const t=TILES[Number(cell.dataset.idx)];if(!t||!["prop","station","util"].includes(t.type))return;
    cell.addEventListener("mouseenter",()=>{const all=[...document.querySelectorAll("#gameWrap .board > .tile")];all.forEach(x=>x.classList.remove("cap-hover-main","cap-hover-group","cap-hover-dim"));all.forEach(x=>{const ct=TILES[Number(x.dataset.idx)];if(!ct)return;if(t.type==="prop"&&ct.type==="prop"&&ct.group===t.group)x.classList.add(ct.id===t.id?"cap-hover-main":"cap-hover-group");else if(x!==cell)x.classList.add("cap-hover-dim");});});
    cell.addEventListener("mouseleave",clearHover);
  });
}
function ensureTooltip(){if(!tooltip){tooltip=document.createElement("div");tooltip.className="capital-tooltip";document.body.appendChild(tooltip);}return tooltip;}
function showTooltip(t,e){
  const tt=ensureTooltip(),kind=t.type==="prop"?"Property":t.type==="station"?"Airport":"Utility";
  let rows=`<span>${"Group"}</span><span>${escapeHtml(propertyGroupLabel(t))}</span><span>${"Purchase"}</span><span>$${t.price||0}</span>`;
  if(t.type==="prop"){
    rows+=`<span>${"Base rent"}</span><span>$${t.rent||0}</span><span>${"Buildings"}</span><span>${t.hotel?("🏨 Hotel"):(t.houses?`🏠 ${t.houses}`:("None"))}</span>`;
  }
  rows+=`<span>${"Status"}</span><span>${propertyStatusLabel(t)}</span>`;
  if(fastPace&&gameSettings.lateGameRentBoost)rows+=`<span>${"Fast mode"}</span><span>+25%</span>`;
  tt.innerHTML=`<div class="tt-top"><div class="tt-color" style="background:${GROUP_UI[t.group]||"#8d9aad"}"></div><div class="tt-name">${escapeHtml(tileLabel(t))}<div class="tt-kind">${escapeHtml(propertyGroupLabel(t))} · ${kind}</div></div><div class="tt-price">$${t.price||0}</div></div><div class="tt-grid">${rows}</div>${t.mortgaged?`<div class="tt-mortgage">${"This property is currently mortgaged."}</div>`:""}`;
  tt.classList.add("show");moveTooltip(e);
}
function showInventoryTooltip(t,e){
  const tt=ensureTooltip();
  tt.innerHTML=propertyTooltipHtml(t);
  tt.classList.add("show");
  moveTooltip(e);
}
function moveTooltip(e){if(!tooltip?.classList.contains("show"))return;const pad=12,r=tooltip.getBoundingClientRect();let x=e.clientX+15,y=e.clientY+15;if(x+r.width>innerWidth-pad)x=e.clientX-r.width-15;if(y+r.height>innerHeight-pad)y=e.clientY-r.height-15;tooltip.style.left=Math.max(pad,x)+"px";tooltip.style.top=Math.max(pad,y)+"px";}
function clearHover(){
  document.querySelectorAll("#gameWrap .cap-hover-main,#gameWrap .cap-hover-group,#gameWrap .cap-hover-dim").forEach(e=>e.classList.remove("cap-hover-main","cap-hover-group","cap-hover-dim"));
  if(inventoryHoverPlayerId!=null&&cap3d.ready)TILES.forEach(t=>{const entry=cap3d.tiles.get(Number(t.id));if(!entry)return;const hovered=cap3d.hoverEntry&&cap3d.hoverEntry.id===Number(t.id);try{entry.group.position.y=hovered?0.05:0;entry.mesh.material[2].emissive.setHex(hovered?0x22344f:0x000000);}catch(_){}});
  inventoryHoverPlayerId=null;if(tooltip)tooltip.classList.remove("show");
}

rollBtn?.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();window.rollDice();});
endTurnBtn?.addEventListener("click",e=>{
  e.preventDefault();e.stopPropagation();
  const p=currentPlayer();if(!p||state!==STATES.TURN_END||modalOpen)return;
  if(mp.active&&!mp.host){mpSend({kind:"action",playerId:mp.clientId,action:{type:"endTurn"}});return;}
  endTurn(p,true);
});
[document.getElementById("d1"),document.getElementById("d2")].forEach(d=>d?.addEventListener("click",e=>{
  e.preventDefault();e.stopPropagation();
  if(!rollBtn?.disabled)window.rollDice();
}));
document.getElementById("btnTutorial")?.addEventListener("click",e=>{
  e.preventDefault();
  e.stopPropagation();
  // Standalone learning mode: never creates or starts a game.
  tutorialStart(true);
});
const HOW_TO_PLAY={
  en:[
    ["🎯","Goal","Be the last player who is not bankrupt."],
    ["🎲","Your turn","Roll two dice and move. Doubles give you another roll, but three doubles in a row send you to Jail. Pass GO to collect $200."],
    ["🏠","Buying","Land on a free property to buy it. If you skip it, it goes to a live auction where every bid resets the 10-second timer."],
    ["🏗","Building","Own a whole color group to double its rent and build houses (evenly), then a hotel. Click any of your properties — on the board or the colored chips in the Players panel — to build, sell or mortgage."],
    ["💸","Rent & debt","Rent grows with buildings; airports pay more the more you own. If you can't pay, buildings are sold and property mortgaged automatically before you go bankrupt."],
    ["📈","Classic values","Prices, rents, house costs and jail rules are the classic Monopoly ones, so a $60 street really does charge $2 and a Boardwalk hotel $2000. The catch-up rule adds 25% to all rent once total cash drops below 45% of the starting total."],
    ["🃏","Cards","Chance and Community Chest can move you, pay you, fine you or send you to Jail. Keep a Get Out of Jail Free card for later."],
    ["🔒","Jail","Roll a double, pay $50, or use a card to get out. After three failed tries you pay $50 and move."],
    ["⌨️","Shortcuts","Space or R — roll · P — pause · Esc — close a window. The game also pauses by itself when you switch tabs."]
  ]
};
document.getElementById("btnHow")?.addEventListener("click",()=>{
  const rows=(HOW_TO_PLAY[lang]||HOW_TO_PLAY.en).map(([icon,title,text])=>`<div class="capital-how-row"><span class="capital-how-icon" aria-hidden="true">${icon}</span><div><strong>${escapeHtml(title)}</strong><p>${escapeHtml(text)}</p></div></div>`).join("");
  howModalRoot.innerHTML=`<div class="modal-bg"><div class="modal capital-how-modal" role="dialog" aria-modal="true" aria-labelledby="howTitle"><h3 id="howTitle">📖 ${T("how")}</h3><div class="capital-how-list">${rows}</div><div class="modal-btns"><button class="btn yes" id="howClose">${"Got it"}</button></div></div></div>`;
  const bg=howModalRoot.querySelector(".modal-bg");
  howModalRoot.querySelector("#howClose").onclick=()=>howModalRoot.innerHTML="";
  bg.onclick=e=>{if(e.target===bg)howModalRoot.innerHTML="";};
  howModalRoot.querySelector("#howClose").focus();
});
document.querySelectorAll("#countRow .count-btn").forEach(b=>b.addEventListener("click",()=>setCount(Number(b.dataset.count))));
document.querySelectorAll("#speedRow .speed-btn").forEach(b=>b.addEventListener("click",()=>setGameSpeed(b.dataset.speed)));
document.getElementById("startingMoneySelect")?.addEventListener("change",e=>setStartingMoney(e.target.value));
document.getElementById("btnGameSettings")?.addEventListener("click",()=>openGameSettings(true));
document.getElementById("tradeBtn")?.addEventListener("click",openTradeModal);

window.Capital={
  start:startGame,back:backToMenu,play:openSetup,select:setCount,
  multiplayer:mpCreate,joinMultiplayer:mpJoin,
  settings:()=>({...gameSettings}),applySettings:s=>applyGameSettings(s),openSettings:openGameSettings,
  settingsDefaults:()=>({...GAME_SETTINGS_DEFAULTS}),
  // Read-only multiplayer state, for the developer panel and for tests. It
  // exposes the object itself rather than a copy, so anything added here is a
  // decision not to hide; the fields are all client-local facts.
  mpInfo:function(){
    const p=currentPlayer();
    return {
      active:!!mp.active,host:!!mp.host,connected:!!mp.connected,room:mp.room||"",
      clientId:mp.clientId||"",hostId:mp.hostId||"",authoritySettled:!!mp.authoritySettled,
      lastTickAgo:mp.lastTickAt?Date.now()-mp.lastTickAt:-1,
      members:(mp.members||[]).map(m=>({clientId:m.clientId,name:m.name,host:!!m.host})),
      remoteMove:mpRemoteMovement?{id:String(mpRemoteMovement.id),from:mpRemoteMovement.from,to:mpRemoteMovement.to,done:!!mpRemoteMovement.done,duration:mpRemoteMovement.duration}:null,
      // Why the roll button is or is not live, so a stuck turn can be read off
      // instead of guessed at. Every field is a local fact about this client.
      turn:{turn:turn,state:state,modalOpen:modalOpen,modalKind:modalKind,
            hasPlayer:!!p,human:p?!!p.human:null,bankrupt:p?!!p.bankrupt:null,
            local:mp.active&&p?!!mpIsLocalPlayer(p):null,inJail:p?!!p.inJail:null,
            rollDisabled:rollBtn?!!rollBtn.disabled:null,validRun:validRun(runId)}
    };
  },
  // Drives the guest-side walk directly, so remote movement can be exercised
  // without a second client. mpActive forces the remote path on.
  remoteWalk:function(m){
    const wasActive=mp.active;
    mp.active=true;mp.host=false;
    try{startRemoteMovement(Object.assign({id:"t_"+Date.now(),playerIndex:0,fromPos:0,steps:8,duration:tokenWalkDuration(8)},m||{}));}
    finally{mp.active=wasActive;}
    return mpRemoteMovement?{id:String(mpRemoteMovement.id),duration:mpRemoteMovement.duration}:null;
  },
  remoteMoveState:function(){return mpRemoteMovement?{id:String(mpRemoteMovement.id),done:!!mpRemoteMovement.done}:null;},
  // Read-only view of the offer screen, so its layout can be inspected and
  // screenshotted without standing up a second player in a live room. Tile ids
  // are resolved against the real board rather than taken on trust, so what a
  // screenshot shows is what a player would actually see.
  // Read-only view of the live auction dialog, so its layout can be inspected
  // and screenshotted without waiting for a real auction to start. Renders the
  // same builder the live path uses.
  auctionPreview:function(){
    const tile=TILES[11];
    const fake={
      tile:tile,turnPlayer:players[0],currentBid:120,highestBidder:2,closed:false,
      clockSeq:0,endsAt:performance.now()+auctionClockTotal(),lastBidAt:performance.now(),
      history:[{playerId:0,amount:100},{playerId:2,amount:120}]
    };
    auctionLastHistoryKey="";
    const en=lang==="en";
    const me=players.find(x=>x.human&&!x.bankrupt)||players[0]||null;
    const bids=`
        <div class="auction-body-top">
          <div class="auction-timer-wrap"><span>${"Time"}</span><strong id="auctionTimer">${auctionSeconds()}</strong></div>
          <div class="auction-stats">
            <div><span>${"Current bid"}</span><strong data-auction-current>$${fake.currentBid}</strong></div>
            <div><span>${"Highest bidder"}</span><strong data-auction-leader>${escapeHtml(playerLabel(players[2]||players[0]))}</strong></div>
            <div><span>${T("yourCash")}</span><strong data-auction-cash>$${Math.max(0,Math.floor(me?.money||0))}</strong></div>
          </div>
        </div>
        <div class="auction-clock" id="auctionClock"><div class="auction-clock-fill" id="auctionClockFill"></div></div>
        <div class="auction-history">${auctionHistoryRendered(fake)||`<div class="auction-empty">${"No bids yet. Be the first to bid."}</div>`}</div>
        ${auctionBidControlsHtml(fake,me)}
        <div class="auction-rule">${`Minimum raise: $${AUCTION_STEP}. Every new bid resets the ${auctionSeconds()}-second timer.`}</div>`;
    window.__auctionPreviewRef=fake;
    auctionClockHardReset(fake);
    window.__auctionPreviewWire=()=>{
      const bg=modalRoot&&modalRoot.querySelector?modalRoot.querySelector(".auction-live-bg"):null;
      if(bg)wireAuctionBidControls(fake,players.find(x=>x.human&&!x.bankrupt)||players[0]||null,bg);
    };
    return auctionShellHtml(fake,bids,"");
  },
  // Runs the live sync against whatever auction dialog is on screen, the same
  // call the 350ms state tick makes. Lets the "history is not rebuilt while
  // the bids are unchanged" behaviour be measured rather than assumed.
  auctionPreviewSync:function(){
    const bg=modalRoot&&modalRoot.querySelector?modalRoot.querySelector(".auction-live-bg"):null;
    if(!bg||!window.__auctionPreviewRef)return null;
    syncAuctionModal(window.__auctionPreviewRef,bg);
    // Painted once per call so the hook shows the clock where it really is,
    // rather than whatever the dialog was built with.
    auctionPaintTimer(window.__auctionPreviewRef,performance.now());
    const fill=bg.querySelector("#auctionClockFill");
    return {rows:bg.querySelectorAll(".auction-history-row").length,clock:fill?fill.style.transform:null};
  },
  tradeOfferPreview:function(o){
    const opt=o||{};
    const pick=v=>(Array.isArray(v)?v:[]).map(id=>TILES[Number(id)]).filter(Boolean);
    return tradeOfferHtml({...opt,leftTiles:pick(opt.leftTiles),rightTiles:pick(opt.rightTiles)});
  }
};
window.renderTokens=renderTokens;window.renderPlayers=renderPlayers;window.updateBadge=updateBadge;window.buildBoard=buildBoard;window.botTurn=beginBotTurn;window.botBuyDecision=botBuyDecision;
window.calcRent=calcRent;window.hasMonopoly=hasMonopoly;window.canBuildHouse=canBuildHouse;window.canBuildHotel=canBuildHotel;window.sendToJail=sendToJail;

/* Tile geometry changes with the viewport, so the cached 2D token positions
   have to be dropped on resize. Debounced, because resize fires continuously
   and measuring forces layout. */
function bindTokenPointResize(){
  let t=0;
  window.addEventListener("resize",()=>{clearTimeout(t);t=setTimeout(()=>{try{invalidateTokenPoints();}catch(_){}},140);});
  window.addEventListener("orientationchange",()=>{clearTimeout(t);t=setTimeout(()=>{try{invalidateTokenPoints();}catch(_){}},260);});
}

function capitalInit(){
  try{installSoundButton();installMusicSettings();buildBoard();renderDice();applyLanguage();updateSoundButtons();updateContinueButton();bindTokenPointResize();}catch(e){console.error("CAPITAL init error",e);}
  try{profileBind();}catch(e){console.error("CAPITAL profile init error",e);}
  // Restore the remembered table size and capital. Applied after the profile
  // read, and through the same setters the buttons use, so the UI reflects it
  // rather than only the values underneath.
  try{
    const p=profileGet();
    setCount(Number(p.count)||4);
    setStartingMoney(Number(p.startingMoney)||selectedStartingMoney);
  }catch(_){}
  try{initBoardView();}catch(e){console.error("CAPITAL view init error",e);}
  try{initDevPanel();}catch(e){console.error("CAPITAL DEV init error",e);}
  try{mpInstallButtons();}catch(e){console.error("CAPITAL multiplayer init error",e);}
  try{mpBootstrapTransport();}catch(e){console.error("CAPITAL multiplayer transport init error",e);}
  try{syncActionPanel();}catch(e){}
  // Do not auto-rejoin here. A stale session used to grab the multiplayer
  // controls on every page load and made Create game appear unresponsive.
  // The menu's Return to room button still restores a valid saved session.
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",capitalInit,{once:true});
else capitalInit();
/* Try the theme immediately, and keep a gesture listener armed until the
   browser actually lets it play. See armMusicUnlock for why this is not a
   one-shot pointerdown handler. */
try{ensureAudio();startMusic();armMusicUnlock();}catch(_){}
