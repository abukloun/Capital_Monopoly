"use strict";

/* ---------- Save / Continue (single player) ----------
   The game is written to localStorage whenever it reaches a stable point
   (a player is about to roll). Multiplayer is never stored: it lives on the
   host and is synchronised through Supabase Realtime. */
const SAVE_KEY="capital.save.v1";
function readSave(){
  try{
    const raw=localStorage.getItem(SAVE_KEY);if(!raw)return null;
    const d=JSON.parse(raw);
    if(!d||d.v!==1||!Array.isArray(d.players)||d.players.length<2||d.players.length>8||!Array.isArray(d.tiles))return null;
    if(!(d.turn>=0&&d.turn<d.players.length))return null;
    if(!d.players.every(p=>p&&Number.isFinite(p.money)&&Number.isInteger(p.pos)&&p.pos>=0&&p.pos<40))return null;
    if(!d.tiles.every(t=>t&&Number.isInteger(t.id)&&!!TILES[t.id]&&(t.owner==null||Number.isInteger(t.owner)&&!!d.players[t.owner])))return null;
    return d;
  }catch(e){return null;}
}
function clearSave(){try{localStorage.removeItem(SAVE_KEY);}catch(e){}updateContinueButton();}
function writeSave(){
  if(mp.active||!players.length||state!==STATES.WAITING_FOR_ROLL||alive().length<2)return false;
  const data={
    v:1,savedAt:Date.now(),
    players:players.map(p=>({...p})),
    tiles:TILES.filter(t=>["prop","station","util"].includes(t.type)).map(t=>({id:t.id,owner:t.owner??null,houses:t.houses||0,hotel:!!t.hotel,mortgaged:!!t.mortgaged})),
    turn,lastDice:[...lastDice],lastRollTotal,completedRounds,totalTurns,fastPace,
    startingMoney:selectedStartingMoney,freeParkingPot:freeParkingPotAmount,gameLog:gameLog.slice(-80),
    decks:{chance:[...cardDecks.chance],chest:[...cardDecks.chest]}
  };
  try{localStorage.setItem(SAVE_KEY,JSON.stringify(data));return true;}catch(e){return false;}
}
function saveGame(){
  try{
    if(mp.active)mpPersistSession();
    if(mp.active&&mp.host)mpCommitState("save");
    if(!mp.active)return writeSave();
    return true;
  }catch(e){return false;}
}
function validDeck(list,cards){return Array.isArray(list)&&new Set(list).size===list.length&&list.every(i=>Number.isInteger(i)&&i>=0&&i<cards.length)?[...list]:null;}
function continueSavedGame(){
  const d=readSave();
  if(!d||mp.active){updateContinueButton();return false;}
  ensureAudio();resetState();
  if([500,1000,1500,2000,3000].includes(Number(d.startingMoney)))selectedStartingMoney=Number(d.startingMoney);
  players=d.players.map((p,i)=>({...p,id:i,color:p.color||PLAYER_COLORS[i],jailCardDecks:Array.isArray(p.jailCardDecks)?p.jailCardDecks:[]}));
  const map=new Map(d.tiles.map(t=>[Number(t.id),t]));
  TILES.forEach(t=>{const x=map.get(t.id);if(x){t.owner=x.owner!=null&&players[x.owner]?Number(x.owner):null;t.houses=Math.max(0,Math.min(4,Number(x.houses)||0));t.hotel=!!x.hotel;t.mortgaged=!!x.mortgaged;}});
  turn=d.turn;state=STATES.WAITING_FOR_ROLL;extraTurnPending=false;
  lastDice=Array.isArray(d.lastDice)?d.lastDice.slice(0,2):[1,1];lastRollTotal=Number(d.lastRollTotal)||0;
  completedRounds=Number(d.completedRounds)||0;totalTurns=Number(d.totalTurns)||0;fastPace=!!d.fastPace;
  freeParkingPotAmount=Math.max(0,Math.round(Number(d.freeParkingPot)||0));
  gameLog=Array.isArray(d.gameLog)?d.gameLog.map(String).slice(-80):[];
  cardDecks.chance=validDeck(d.decks?.chance,CHANCE_CARDS)||shuffledCardIndices("chance");
  cardDecks.chest=validDeck(d.decks?.chest,CHEST_CARDS)||shuffledCardIndices("chest");
  menuScreen.style.display="none";setupScreen.style.display="none";gameWrap.style.display="block";
  toggleMusicSettings(false);installSoundButton();startMusic();buildBoard();renderVacationPot();renderDice();renderTokens();renderPlayers();renderEventLog();updateBadge();refreshDevPlayers();renderPauseUI();
  log("Saved game restored.");
  const p=currentPlayer();
  if(p&&p.bankrupt){nextTurn();}
  else if(p&&!p.human)scheduleBotAction(p,()=>beginBotTurn(p),350);
  return true;
}
function loadGame(){return readSave();}
function updateContinueButton(){
  const menu=document.getElementById("menuButtons");if(!menu)return;
  let btn=document.getElementById("btnContinue");
  const d=readSave();
  if(!d){btn?.remove();document.getElementById("setupSaveNote")?.remove();return;}
  if(!btn){
    btn=document.createElement("button");btn.id="btnContinue";btn.type="button";btn.className="btn yes wide capital-continue-btn";
    btn.addEventListener("click",e=>{e.preventDefault();continueSavedGame();});
    menu.insertBefore(btn,menu.firstChild);
  }
  const me=d.players.find(p=>p.human)||d.players[0];
  const when=new Date(d.savedAt||Date.now());
  const date=when.toLocaleDateString("en-US",{day:"numeric",month:"short"})+" "+when.toLocaleTimeString("en-US",{hour:"2-digit",minute:"2-digit"});
  const round=(Number(d.completedRounds)||0)+1;
  btn.innerHTML=`<span class="cc-title">▶ ${"Continue game"}</span><span class="cc-sub">${"Round"} ${round} · $${Math.max(0,Math.floor(me?.money||0)).toLocaleString("en-US")} · ${escapeHtml(date)}</span>`;
  // Warn on the setup screen that a new game replaces the saved one.
  const start=document.getElementById("btnStart");
  if(start&&!document.getElementById("setupSaveNote")){const n=document.createElement("p");n.id="setupSaveNote";start.closest(".modal-btns")?.after(n);}
  const note=document.getElementById("setupSaveNote");
  if(note)note.textContent="Starting a new game replaces your saved game.";
}
window.saveGame=saveGame;window.loadGame=loadGame;

function resetState(){
  pausedSteps.length=0;clearMovingPiece();dropRemoteMovement();mpPendingDebt=null;localDebtSession=null;debtDialogDismissed=false;lastRemoteDebtData=null;hideDebtResumeButton();debtConfirmOpen=false;
  document.querySelectorAll(".capital-float-amount").forEach(el=>el.remove());
  cap3d.tokens.forEach(slot=>{slot.animating=false;slot.vis.init=false;});
  for(const f of cap3dFx.floaters){f.spr.parent?.remove(f.spr);f.tex.dispose();f.mat.dispose();}
  cap3dFx.floaters.length=0;boardVisualDirty=true;
  cancelFrames();cancelBotTimers();runId++;modalOpen=false;modalKind=null;completedRounds=0;totalTurns=0;fastPace=false;
  pausedByUser=false;syncPause();renderPauseUI();
  // A live auction keeps its own timers; left running it would close dialogs in the next game.
  if(activeAuction){activeAuction.closed=true;auctionCancelTimers(activeAuction);activeAuction=null;}
  rentIndicators.forEach(e=>clearTimeout(e.timer));rentIndicators.clear();pendingRoll=null;freeParkingPotAmount=0;
  mpStopAuctionClock();mpPendingCard=null;authoritativeModalData=null;mp.lastModalSig="";mpPendingTrade=null;mpLastTradeId=null;
  if(toastStack){toastStack.remove();toastStack=null;}clearActionEventQueue();if(modalRoot)modalRoot.innerHTML="";if(howModalRoot)howModalRoot.innerHTML="";if(tooltip)tooltip.classList.remove("show");tutorialClearFocus();document.getElementById("capitalTutorial")?.remove();tutorialActive=false;tutorialStep=0;
  document.querySelectorAll("#gameWrap .cap-hover-main,#gameWrap .cap-hover-group,#gameWrap .cap-hover-dim").forEach(e=>e.classList.remove("cap-hover-main","cap-hover-group","cap-hover-dim"));
  TILES.forEach(t=>{if(["prop","station","util"].includes(t.type)){t.owner=null;t.houses=0;t.hotel=false;t.mortgaged=false;}});
  players=[];turn=0;state=STATES.WAITING_FOR_ROLL;extraTurnPending=false;lastRollTotal=0;lastDice=[1,1];previousMoney=new Map();playerPanelCache.forEach(c=>c.row.remove());playerPanelCache.clear();gameLog=[];renderDice();updateBadge();
  // Drop the standing total and the previous roll's facing, so a new game does
  // not open with the last game's number still on the board.
  try{cap3d.prevDiceKey=null;cap3d.prevDiceVals=null;cap3dDiceSumDraw(true);}catch(_){}
  const logEl=document.getElementById("eventlog");if(logEl)logEl.innerHTML="";
}

function mpMembersSortedFrom(list){return [...(Array.isArray(list)?list:[])].sort((a,b)=>(a.joinedAt||0)-(b.joinedAt||0)||String(a.clientId).localeCompare(String(b.clientId))).slice(0,8);}

function startGame(startingMoneyOverride=null){
  ensureAudio();resetState();
  if(startingMoneyOverride!=null){const sm=Number(startingMoneyOverride);if([500,1000,1500,2000,3000].includes(sm))selectedStartingMoney=sm;}
  const startingMoney=selectedStartingMoney;
  const nick=(document.getElementById("nickInput")?.value||"Player").trim()||"Player";const count=Math.max(2,Math.min(8,Number(selectedCount)||4));
  // Starting a game is the clearest signal that a name was chosen on purpose,
  // so this is where the profile picks it up. Capital and table size are
  // remembered too: re-picking them every session is pure friction.
  profileSet({name:nick,count:count,startingMoney:startingMoney});
  completedRounds=0;totalTurns=0;fastPace=false;
  if(mp.active){
    const members=mp.pendingStart&&mp.pendingStart.length?mpMembersSortedFrom(mp.pendingStart):mpMembersSorted();
    mp.members=members;
    const seatColors=assignPlayerColors(members.map(m=>m&&m.color));
    players=members.map((m,i)=>({id:i,name:m.name||"Player",human:true,mpClientId:m.clientId,color:seatColors[i],money:startingMoney,pos:0,inJail:false,jailAttempts:0,getOutCards:0,doubles:0,bankrupt:false}));
    mp.pendingStart=null;
  }else{
    const seatColors=assignPlayerColors([profileColor()].concat(Array(count-1).fill(null)));
    players=[{id:0,name:nick,human:true,color:seatColors[0],money:startingMoney,pos:0,inJail:false,jailAttempts:0,getOutCards:0,doubles:0,bankrupt:false}];
    const names=BOT_NAMES_EN;
    for(let i=1;i<count;i++)players.push({id:i,name:names[i-1],human:false,color:seatColors[i],money:startingMoney,pos:0,inJail:false,jailAttempts:0,getOutCards:0,doubles:0,bankrupt:false,personality:personalityForBot(i)});
  }
  // RichUp-style random seat order: shuffle a copy so the lobby roster stays
  // untouched, then hand out board seats in the shuffled order.
  if(gameSettings.randomizePlayerOrder&&players.length>1){
    const order=players.map((_,i)=>i);
    for(let i=order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}
    players=order.map(i=>players[i]);
    players.forEach((p,i)=>{p.id=i;});
  }
  resetCardDecks();
  turn=0;state=STATES.WAITING_FOR_ROLL;menuScreen.style.display="none";setupScreen.style.display="none";gameWrap.style.display="block";toggleMusicSettings(false);installSoundButton();startMusic();buildBoard();renderDice();renderTokens();renderPlayers();updateBadge();refreshDevPlayers();renderPauseUI();renderSpeedUI();invalidateTokenPoints();log(T("gameStarted"));saveGame();
  try{syncActionPanel();setBoardView(boardView);}catch(_){}
  if(mp.active&&mp.host)mpPublishSnapshot(true);
}

function setCount(n){selectedCount=Math.max(2,Math.min(8,Number(n)||4));window.chosenCount=selectedCount;document.querySelectorAll("#countRow .count-btn").forEach(b=>b.classList.toggle("sel",Number(b.dataset.count)===selectedCount));if(typeof renderSetupExtras==="function")renderSetupExtras();}
function setStartingMoney(n){const v=Number(n);selectedStartingMoney=[500,1000,1500,2000,3000].includes(v)?v:1500;const el=document.getElementById("startingMoneySelect");if(el)el.value=String(selectedStartingMoney);window.chosenStartingMoney=selectedStartingMoney;if(typeof renderSetupExtras==="function")renderSetupExtras();}
function openSetup(){ensureAudio();startMusic();menuScreen.style.display="none";setupScreen.style.display="flex";setCount(selectedCount);setStartingMoney(selectedStartingMoney);}
function replayToSetup(){
  resetState();
  gameWrap.style.display="none";
  menuScreen.style.display="none";
  setupScreen.style.display="flex";
  setCount(selectedCount);
  setStartingMoney(selectedStartingMoney);
  const nick=document.getElementById("nickInput");
  if(nick)nick.focus();
}
function backToMenu(){resetState();gameWrap.style.display="none";setupScreen.style.display="none";menuScreen.style.display="flex";ensureAudio();startMusic();updateSoundButtons();updateContinueButton();}
