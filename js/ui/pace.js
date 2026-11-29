"use strict";
/* ---------- Game speed (single player) ----------
   "fast" shortens bot thinking, dice, movement, pop-ups and auctions.
   Multiplayer always runs at normal speed so every screen stays in step. */
const PREFS_KEY="capital.prefs.v1";
let gameSpeed="normal";
let prefsSaved={};
try{prefsSaved=JSON.parse(localStorage.getItem(PREFS_KEY)||"{}")||{};}catch(e){prefsSaved={};}
if(prefsSaved.speed==="fast")gameSpeed="fast";
function savePrefs(){
  // One key for the whole settings object, so music volume and speed cannot
  // clobber each other by each writing only their own field.
  try{localStorage.setItem(PREFS_KEY,JSON.stringify({speed:gameSpeed,music:musicVolume,sfx:sfxVolume}));}catch(e){}
}
function isFast(){return gameSpeed==="fast"&&!mp.active;}
function auctionSeconds(){return isFast()?4:5;}
function setGameSpeed(v){
  gameSpeed=v==="fast"?"fast":"normal";
  savePrefs();
  renderSpeedUI();
}
function renderSpeedUI(){
  document.querySelectorAll("#speedRow .speed-btn").forEach(b=>{const on=b.dataset.speed===gameSpeed;b.classList.toggle("sel",on);b.setAttribute("aria-checked",String(on));b.textContent=b.dataset.speed==="fast"?"⏩ "+T("speedFast"):"▶ "+T("speedNormal");});
  const lbl=document.getElementById("speedLabel");if(lbl)lbl.textContent=T("speed");
  const btn=document.getElementById("capitalSpeedBtn");
  if(btn){
    btn.style.display=mp.active?"none":"";
    btn.textContent=gameSpeed==="fast"?"2×":"1×";
    btn.classList.toggle("is-fast",gameSpeed==="fast");
    const label=`${T("speed")}: ${gameSpeed==="fast"?T("speedFast"):T("speedNormal")}`;
    btn.title=label;btn.setAttribute("aria-label",label);btn.setAttribute("aria-pressed",String(gameSpeed==="fast"));
  }
}

/* ---------- Pause while the page is hidden ----------
   Browsers keep firing timers in background tabs, so without this the bots
   keep playing (and the music keeps going) while the game is minimized or
   another tab is open. Game steps that fall due while paused are queued and
   run in order when the page becomes visible again. */
let gamePaused=false;
let pausedByHide=false;   // the tab/window is hidden
let pausedByUser=false;   // the player pressed Pause (button or P key)
let musicPausedByPause=false;
const pausedSteps=[];
// Only single-player games pause; a multiplayer host must keep serving the other players.
function whenRunning(fn){
  const generation=runId;
  const guarded=()=>{if(validRun(generation))fn();};
  if(gamePaused&&!mp.active)pausedSteps.push(guarded);else guarded();
}
function pauseGame(){
  if(gamePaused)return;
  gamePaused=true;
  if(musicEl&&!musicEl.paused){musicEl.pause();musicPausedByPause=true;}
  // Single-player auctions keep their remaining time. In multiplayer the host's clock is shared, so it keeps running.
  if(!mp.active&&activeAuction&&!activeAuction.closed)activeAuction.pausedLeft=Math.max(0,activeAuction.endsAt-performance.now());
}
/* ---------- Turn clock (optional, RichUp-style) ----------
   Host-side only. When the clock is on and a turn sits idle past the limit,
   the host takes the least destructive default: roll, roll out of Jail, send
   a skipped purchase to auction, or finish an empty tile action. It never
   bids in an auction, never sells assets, and never resolves a card or a
   debt - those keep their own flows and timers. */
let turnClockAt=0,turnClockBadge=null;
function touchTurnClock(){turnClockAt=Date.now();}
function updateTurnClockBadge(limit){
  if(!limit||!players.length||state===STATES.GAME_OVER||gameWrap?.style.display!=="block"){if(turnClockBadge)turnClockBadge.style.display="none";return;}
  if(!turnClockBadge){turnClockBadge=document.createElement("div");turnClockBadge.id="turnClockBadge";document.body.appendChild(turnClockBadge);}
  const left=Math.max(0,Math.ceil((turnClockAt+limit-Date.now())/1000));
  turnClockBadge.style.display="block";turnClockBadge.textContent="⏱ "+left;turnClockBadge.classList.toggle("low",left<=15);
}
function turnClockTick(){
  const limit=turnTimerLimit();
  updateTurnClockBadge(limit);
  if(!limit||!players.length||state===STATES.GAME_OVER)return;
  if(gamePaused&&!mp.active)return;
  if(mp.active&&!mp.host)return;
  if(!mpGameRunning())return;
  if(activeAuction||mpPendingDebt||mpPendingCard)return;
  const p=currentPlayer();
  if(!p||p.bankrupt||p.left)return;
  if(Date.now()-turnClockAt<limit)return;
  turnClockAt=Date.now();
  if(modalOpen){
    if(modalKind==="buy"){const t=TILES[p.pos];if(t&&t.owner==null){if(gameSettings.auctionOnDecline){startHumanAuction(p,t);}else{clearModal();completeTileAction(p);}}return;}
    if(modalKind==="jail"){beginTurnRoll(p,true);return;}
    return;
  }
  if(state===STATES.WAITING_FOR_ROLL){if(mp.active)beginTurnRoll(p,!!p.inJail);else rollDice();return;}
  if(state===STATES.TILE_ACTION&&!modalOpen){completeTileAction(p);return;}
}
setInterval(turnClockTick,1000);
function resumeGame(){
  if(!gamePaused)return;
  gamePaused=false;
  if(activeAuction&&!activeAuction.closed&&activeAuction.pausedLeft!=null){activeAuction.endsAt=performance.now()+activeAuction.pausedLeft;activeAuction.pausedLeft=null;}
  if(musicPausedByPause){musicPausedByPause=false;startMusic();}
  pausedSteps.splice(0).forEach(fn=>{try{fn();}catch(e){console.error("CAPITAL resume error",e);}});
  touchTurnClock();
}
function syncPause(){if(pausedByHide||pausedByUser)pauseGame();else resumeGame();}
document.addEventListener("visibilitychange",()=>{pausedByHide=document.hidden;syncPause();});

function canUserPause(){return !mp.active&&players.length>0&&state!==STATES.GAME_OVER&&gameWrap?.style.display==="block";}
function renderPauseUI(){
  const btn=document.getElementById("capitalPauseBtn");
  if(btn){
    btn.style.display=canUserPause()||pausedByUser?"":"none";
    btn.textContent=pausedByUser?"▶":"⏸";
    const label=pausedByUser?("Resume game (P)"):("Pause game (P)");
    btn.title=label;btn.setAttribute("aria-label",label);btn.setAttribute("aria-pressed",String(pausedByUser));
  }
  // Keep keyboard focus out of the board and dialogs while paused.
  [gameWrap,modalRoot].forEach(el=>{if(el)el.inert=pausedByUser;});
  let overlay=document.getElementById("capitalPauseOverlay");
  if(!pausedByUser){if(overlay)overlay.remove();return;}
  if(!overlay){overlay=document.createElement("div");overlay.id="capitalPauseOverlay";document.body.appendChild(overlay);}
  overlay.innerHTML=`<div class="capital-pause-card" role="dialog" aria-modal="true" aria-labelledby="capitalPauseTitle"><div class="capital-pause-icon" aria-hidden="true">⏸</div><h3 id="capitalPauseTitle">${"Game paused"}</h3><p>${"Bots, timers and music are stopped. Nothing happens until you resume."}</p><button class="btn yes" type="button" id="capitalPauseResume">▶ ${"Resume"}</button><small>${"or press P"}</small></div>`;
  const resume=overlay.querySelector("#capitalPauseResume");
  resume.onclick=()=>setUserPause(false);
  resume.focus();
}
function setUserPause(on){
  const next=!!on&&canUserPause();
  if(next===pausedByUser)return;
  pausedByUser=next;
  syncPause();renderPauseUI();
}
function toggleUserPause(){setUserPause(!pausedByUser);}

function scheduleBotAction(p,fn,delay=350){
  if(!p)return;
  const localRun=runId;
  const id=setTimeout(()=>{
    botTimers.delete(id);
    whenRunning(()=>{
      if(!validRun(localRun)||!validTurn(p)||state===STATES.GAME_OVER||modalOpen)return;
      fn();
    });
  },isFast()?Math.max(120,Math.min(200,Math.round(delay*.4))):Math.max(300,Math.min(500,delay)));
  botTimers.add(id);
}
