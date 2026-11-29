"use strict";
/* ---------- State machine ---------- */
function setState(next){
  boardVisualDirty=true;touchTurnClock();
  state=next;updateBadge();
}
function validTurn(p){return !!p&&players[turn]===p&&!p.bankrupt&&!p.left;}
function canManageTurn(){
  if(state===STATES.WAITING_FOR_ROLL||state===STATES.TURN_END||!!localDebtSession)return true;
  if(debtDialogDismissed&&mp.active&&mpPendingDebt){const debtor=players.find(x=>x&&x.id===Number(mpPendingDebt.playerId));return !!debtor&&mpIsLocalPlayer(debtor);}
  return false;
}

function animateDice(a,b,onDone){
  const localRun=runId;
  const stage=document.getElementById("diceStage");
  const d1=document.getElementById("d1"),d2=document.getElementById("d2");
  if(!d1||!d2){onDone?.(a,b);return;}
  const finalA=Math.max(1,Math.min(6,Number(a)||1));
  const finalB=Math.max(1,Math.min(6,Number(b)||1));
  const duration=capDiceRollDuration();
  let finished=false;
  const finish=()=>{
    if(finished)return;finished=true;
    if(!validRun(localRun))return;
    setDie(d1,finalA);setDie(d2,finalB);
    d1.classList.remove("rolling");d2.classList.remove("rolling");
    if(stage)stage.classList.remove("rolling");
    lastDice=[finalA,finalB];
    renderDice(false);
    if(onDone)setTimeout(()=>{if(validRun(localRun))onDone(finalA,finalB);},40);
  };
  if(stage){stage.style.setProperty("--dice-roll-duration",duration+"ms");stage.classList.remove("rolling");void stage.offsetWidth;stage.classList.add("rolling");}
  playDiceSfx();
  if(!cap2dRollLiveDice(finalA,finalB,duration,finish))setTimeout(finish,duration+100);
  d1.classList.remove("rolling");d2.classList.remove("rolling");void d1.offsetWidth;
  d1.classList.add("rolling");d2.classList.add("rolling");
}

function clearMovingPiece(){
  // Cancel the walk's clock too: leaving it pending would let a stale walk
  // write a transform onto a piece that no longer exists.
  if(localWalkFrame){cancelWalkFrame(localWalkFrame);localWalkFrame=null;}
  if(boardEl)boardEl.querySelectorAll(".moving-piece").forEach(el=>el.remove());
  movingPieceEl=null;
  movingPlayerId=null;
}
function makeMovingPiece(p){
  const d=document.createElement("div");
  d.className="player-piece moving-piece";
  d.dataset.playerId=p.id;
  d.style.setProperty("--piece-color",p.color);
  d.style.transformOrigin="50% 50%";
  d.setAttribute("aria-label",playerLabel(p));
  d.title=playerLabel(p);
  d.innerHTML=`<span class="piece-shadow"></span><span class="piece-base"></span><span class="piece-body"><span class="piece-tie"></span></span><span class="piece-head"><span class="piece-eye left"></span><span class="piece-eye right"></span></span>`;
  return d;
}
/* ---------- 2D token geometry ----------
   tokenPoint used to call getBoundingClientRect() on the tile and on the
   board for every step, and getComputedStyle() for the border width. Both
   force a synchronous layout, which is what made 2D movement feel laggy.

   Positions never change between moves, so they are measured once into a
   cache and reused. The cache is invalidated on resize and on view switch,
   and measured up front for the whole board so a roll never pays the cost
   mid-animation. The board border is read from offsetWidth instead of a
   computed style, which does not trigger layout. */
let TOKEN_W=27,TOKEN_H=27; /* round token: diameter is 3.77% of the board width, same as --tok in board-2d-photo.css, set in measureTokenPoints */
let tokenPts=null,tokenPtsStamp=0;
function tokenNudge(tile){
  /* keep in sync with the board CSS: resting tokens sit 1.2% of the board width toward the outer edge */
  const o=boardEl.clientWidth*0.012,c=tile.classList;
  return c.contains("tile-type-go")?{x:0,y:o}:c.contains("tile-top")?{x:0,y:-o}:c.contains("tile-bottom")?{x:0,y:o}:c.contains("tile-left")?{x:-o,y:0}:c.contains("tile-right")?{x:o,y:0}:{x:0,y:0};
}
function measureTokenPoints(){
  if(!boardEl)return null;
  const br=boardEl.getBoundingClientRect();
  const border=boardEl.offsetWidth-boardEl.clientWidth;
  TOKEN_W=TOKEN_H=Math.max(14,Math.round(boardEl.clientWidth*0.0377*10)/10);
  const pts=new Map();
  for(let i=0;i<TILES.length;i++){
    const tile=document.getElementById("tile-"+i);if(!tile)continue;
    const tr=tile.getBoundingClientRect();
    pts.set(i,{
      x:tr.left-br.left-border+(tr.width/2)-(TOKEN_W/2)+tokenNudge(tile).x,
      y:tr.top-br.top-border+(tr.height/2)-(TOKEN_H/2)+tokenNudge(tile).y
    });
  }
  tokenPts=pts;tokenPtsStamp=Date.now();
  return pts;
}
function invalidateTokenPoints(){
  tokenPts=null;tokenPtsStamp=0;
  // Re-measure once the new layout has settled, so the next roll is smooth.
  if(typeof requestAnimationFrame==="function")requestAnimationFrame(()=>{try{measureTokenPoints();}catch(_){}});
}
function tokenPoint(tileId){
  if(!boardEl)return null;
  const id=((Number(tileId)||0)%40+40)%40;
  if(!tokenPts)measureTokenPoints();
  const p=tokenPts&&tokenPts.get(id);
  return p?{x:p.x,y:p.y}:null;
}
/* ---------- shared 2D walk path ----------
   Local moves and remote (multiplayer) moves walk the board the same way, so
   both build the path here instead of each easing a straight line between
   two tiles. A straight line on a Monopoly board cuts diagonally through the
   middle, which is what made the piece leave the perimeter it is supposed to
   follow. Returns null if the geometry for any waypoint is missing, so the
   caller can fall back to snapping rather than animating into nowhere. */
function tokenWalkPath(fromPos,steps,startX,startY){
  const nodes=[{x:startX,y:startY}];
  for(let k=1;k<=steps;k++){
    const pt=tokenPoint((fromPos+k)%40);
    if(!pt)return null;
    nodes.push(pt);
  }
  // Arc-length table: the ease is applied to distance travelled, not per
  // segment, so the piece never stalls on a tile corner or races through one.
  const cum=[0];
  for(let s=1;s<nodes.length;s++)cum.push(cum[s-1]+Math.hypot(nodes[s].x-nodes[s-1].x,nodes[s].y-nodes[s-1].y));
  return {nodes,cum,length:cum[cum.length-1],last:nodes[nodes.length-1]};
}
// Position at distance d along a walk path. Writes x/y only: the piece glides
// with no per-tile hop and no squash, so a long roll reads as one smooth
// slide. Landing feedback is the destination tile's own cap-landed pulse.
function tokenWalkAt(path,d){
  let si=0;
  while(si<path.cum.length-2&&path.cum[si+1]<d)si++;
  const segLen=Math.max(1e-6,path.cum[si+1]-path.cum[si]);
  const f=Math.min(1,Math.max(0,(d-path.cum[si])/segLen));
  const a=path.nodes[si],b=path.nodes[si+1];
  // The round board token has a forward-facing pair of eyes. Keep that
  // facing aligned with the segment it is walking instead of snapping back
  // to its default direction while the position is animated.
  const angle=Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI;
  return {x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f,angle};
}
// One duration for every 2D move, local or remote, so a piece never arrives
// early or late depending on who is animating it.
function tokenWalkDuration(steps){
  const pace=isFast()?.6:1;
  return Math.min(2400*pace,Math.max(420*pace,(300+Math.max(1,steps)*135)*pace));
}
/* Tile-by-tile 2D movement.

   This used to ease a single straight line from the starting tile to the
   destination: `x = fromX + (target.x-fromX)*ease(t)`. On a Monopoly board
   that line cuts diagonally through the middle of the board, so the piece
   ignored the perimeter it is supposed to walk and slid across open space.
   The per-step hop hid some of it, but the piece still visibly left the
   board's edge, which is what made 2D look broken next to 3D.

   3D walks real waypoints: it builds a point per tile and moves along that
   polyline at constant speed. This now does the same. Waypoints come from
   the cached token map, so no layout is forced, and an arc-length table
   keeps the travel speed even, so the piece never stalls on a tile corner
   and never races through one.

   Timing mirrors cap3dAnimateMove3D so a move takes the same wall-clock
   time in both views, and the piece glides: no per-tile hop, no squash.
   Those were the last differences between the two views, and keeping them
   cost a visible stutter on every roll — the piece pulsed once per tile
   while sliding, which read as a limp rather than a walk. Landing feedback
   is the destination tile's own cap-landed pulse, which is unaffected. */
function animatePieceTo(tileId,done){
  if(!movingPieceEl){done?.();return;}
  const fromX=parseFloat(movingPieceEl.dataset.x||"0");
  const fromY=parseFloat(movingPieceEl.dataset.y||"0");
  const steps=Math.max(1,moveStepCount);
  const fromPos=((Number(movingPieceEl.dataset.fromPos)||0)%40+40)%40;
  const path=tokenWalkPath(fromPos,steps,fromX,fromY);
  if(!path){done?.();return;}
  const last=path.last,L=path.length;
  const startFacing=tokenWalkAt(path,0).angle;
  const finalFacing=tokenWalkAt(path,L).angle;
  movingPieceEl.style.setProperty("transform",`translate3d(${fromX}px,${fromY}px,0) rotate(${startFacing}deg)`,"important");
  if(!(L>0.5)){movingPieceEl.style.setProperty("transform",`translate3d(${last.x}px,${last.y}px,0) rotate(${finalFacing}deg)`,"important");movingPieceEl.dataset.x=String(last.x);movingPieceEl.dataset.y=String(last.y);done?.();return;}

  // Same curve as cap3dAnimateMove3D, so both views move at the same pace.
  const duration=tokenWalkDuration(steps);
  const t0=performance.now();
  const ease=t=>t<0.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;

  const frame=ts=>{
    if(!movingPieceEl||!movingPieceEl.isConnected){done?.();return;}
    const t=Math.min(1,(ts-t0)/duration);
    const pt=tokenWalkAt(path,ease(t)*L);
    movingPieceEl.style.setProperty("transform",`translate3d(${pt.x}px,${pt.y}px,0) rotate(${pt.angle}deg)`,"important");
    if(t<1){localWalkFrame=scheduleWalkFrame(frame);return;}
    movingPieceEl.style.setProperty("transform",`translate3d(${last.x}px,${last.y}px,0) rotate(${finalFacing}deg)`,"important");
    movingPieceEl.dataset.x=String(last.x);movingPieceEl.dataset.y=String(last.y);
    done?.();
  };
  // The walk drives the turn itself - done() is what lands the piece - so it
  // must not depend on a tab being visible to keep ticking.
  localWalkFrame=scheduleWalkFrame(frame);
}
function animateMove(p,steps,onDone){
  if(!validTurn(p))return;
  clearMovingPiece();
  setState(STATES.MOVING);
  const localRun=runId;
  const moveSteps=Math.max(0,Number(steps)||0);
  const fromPos=((Number(p.pos)||0)%40+40)%40;
  const finalPos=(fromPos+moveSteps)%40;
  moveStepCount=Math.max(1,moveSteps);
  movingPlayerId=p.id;
  const mpMoveId=`${runId}-${p.id}-${Date.now()}-${Math.random().toString(36).slice(2,7)}`;
  // Tell clients how long this move really takes. A hardcoded 450ms made every
  // remote piece land long before the host's own piece, which is most visible
  // now that a 12-tile move takes ~1.9s instead of a single 450ms slide.
  mpAuthoritativeMovement={id:mpMoveId,playerId:p.mpClientId||null,playerIndex:p.id,fromPos,steps:moveSteps,toPos:finalPos,duration:Math.round(tokenWalkDuration(moveSteps)),startedAt:Date.now()};
  movingPieceEl=makeMovingPiece(p);
  boardEl.appendChild(movingPieceEl);
  const startPoint=tokenPoint(fromPos),targetPoint=tokenPoint(finalPos);
  if(!startPoint||!targetPoint){
    p.pos=finalPos;
    if(moveSteps>0&&fromPos+moveSteps>=40)awardGoReward(p,finalPos===0);
    mpAuthoritativeMovement=null;clearMovingPiece();renderTokens();renderPlayers();onDone?.();return;
  }
  // The walk path is rebuilt from the tile the piece left, so remember it.
  movingPieceEl.dataset.fromPos=String(fromPos);
  movingPieceEl.style.setProperty("transform",`translate3d(${startPoint.x}px,${startPoint.y}px,0)`,"important");
  movingPieceEl.dataset.x=String(startPoint.x);
  movingPieceEl.dataset.y=String(startPoint.y);
  renderTokens();
  if(mp.active&&mp.host){
    mpRealtimeEvent("PLAYER_MOVED",{movement:{...mpAuthoritativeMovement,startedAt:Date.now()}});
    mpPublishSnapshot(true);
  }

  let finished=false;
  const finish=()=>{
    if(finished)return;finished=true;
    if(!validRun(localRun)||state!==STATES.MOVING||!validTurn(p)){
      clearMovingPiece();renderTokens();return;
    }
    p.pos=finalPos;
    const passedGo=moveSteps>0 && fromPos+moveSteps>=40;
    if(passedGo){
      awardGoReward(p,finalPos===0);
    }
    mpAuthoritativeMovement=null;
    clearMovingPiece();
    renderTokens();renderPlayers();
    if(mp.active&&mp.host){
      mpRealtimeEvent("PLAYER_MOVE_FINISHED",{playerId:p.mpClientId||null,playerIndex:p.id,toPos:p.pos});
    }
    const tile=document.getElementById("tile-"+p.pos);
    if(tile){tile.classList.remove("cap-landed");void tile.offsetWidth;tile.classList.add("cap-landed");}
    whenRunning(()=>{onDone?.();if(mp.active&&mp.host)mpPublishSnapshot(true);});
  };
  SFX.step();
  // In 3D the SAME finish()/landPlayer() continuation runs, but only after the
  // 3D tile-by-tile animation truly completes (Promise resolution, not a timeout).
  if(cap3dCanAnimateMove(p)){cap3dAnimateMove3D(p,fromPos,moveSteps,finalPos,localRun).then(function(){finish();});}
  else animatePieceTo(finalPos,finish);
}
window.animateMove=animateMove;

function awardGoReward(p,landedExactly){
  const amount=landedExactly?goLandingBonus():goPassBonus();
  p.money+=amount;SFX.income();
  const message=landedExactly?`lands on GO and collects $${amount}`:`passes GO and collects $${amount}`;
  log(`${playerLabel(p)} ${message}.`);
  toast(`💰 ${playerLabel(p)} +$${amount}`,'good');
  showActionEvent("go",p,{
    titleEn:landedExactly?"LANDED ON GO":"PASSED GO",
    detailEn:landedExactly?"Bonus for landing exactly on GO":"Salary collected for completing a lap",
    amount,icon:landedExactly?"★":"➜",tone:"green",duration:1350
  });
}

function beginTurnRoll(p,jailRoll=false,forcedA=null,forcedB=null){
  if(!validTurn(p)||modalOpen)return;
  if(state!==STATES.ROLLING)setState(STATES.ROLLING);
  const d1=forcedA??(1+Math.floor(Math.random()*6));
  const d2=forcedB??(1+Math.floor(Math.random()*6));
  pendingRoll={playerId:p.id,d1,d2,jailRoll};
  if(mp.active&&mp.host){
    mpRealtimeEvent("DICE_ROLLED",{playerId:p.mpClientId||null,playerIndex:p.id,d1,d2});
    mpPublishSnapshot(true);
  }
  animateDice(d1,d2,(a,b)=>whenRunning(()=>{
    if(validTurn(p)&&state===STATES.ROLLING)resolveRoll(p,a,b,jailRoll);
  }));
}

function resolveRoll(p,d1,d2,jailRoll){
  pendingRoll=null;
  if(!validTurn(p)||state!==STATES.ROLLING)return;
  const total=d1+d2,isDouble=d1===d2;lastRollTotal=total;
  // The celebration fires on the roll itself, not after the piece has
  // finished walking, so the two dice the player is looking at are the ones
  // that light up.
  if(isDouble&&!cap3dReducedMotion)try{cap3dFxDouble&&cap3dFxDouble();}catch(_){}
  if(isDouble)try{SFX.double();}catch(_){}
  log(`${playerLabel(p)} rolled ${d1} + ${d2} = ${total}${isDouble?" — double, another turn!":"."}`);tutorialAfterRoll();
  if(jailRoll){
    if(isDouble){p.inJail=false;p.jailAttempts=0;p.doubles=0;extraTurnPending=false;log(`${playerLabel(p)} rolled a double (${d1} + ${d2}) and leaves Jail.`);showActionEvent("jailfree",p,{titleEn:"OUT OF JAIL",detailEn:`Double ${d1} + ${d2}`,icon:"🔓",tone:"green",duration:1350});SFX.coin();}
    else{p.jailAttempts=(p.jailAttempts||0)+1;if(p.jailAttempts>=3){const fineAmt=jailFineAmount();requirePayment(p,fineAmt,null,"Jail fine · three failed double rolls",settled=>{if(settled){addVacationCash(fineAmt);SFX.penalty();p.inJail=false;p.jailAttempts=0;p.doubles=0;extraTurnPending=false;log(`${playerLabel(p)} failed to roll a double three times, pays $${fineAmt} and moves ${total}.`);showActionEvent("jailfee",p,{titleEn:"JAIL FEE PAID",detailEn:"Three failed double rolls",amount:-fineAmt,icon:"🔓",tone:"red",duration:1450});renderPlayers();if(validTurn(p)){animateMove(p,total,()=>landPlayer(p));return;}}renderPlayers();endTurn(p);});return;}else{log(`${playerLabel(p)} failed the Jail roll (${d1} + ${d2}) and stays in Jail.`);endTurn(p);return;}}
  }else{
    p.doubles=isDouble?(p.doubles||0)+1:0;
    if(isDouble&&p.doubles>=3){p.doubles=0;extraTurnPending=false;sendToJail(p);endTurn(p);return;}
    extraTurnPending=isDouble;
    // The second double is the one that matters: the next one costs the
    // player their turn and their freedom. Nothing used to say so.
    if(isDouble&&p.doubles===2){
      try{SFX.doubleWarn();}catch(_){}
      const warn=`${playerLabel(p)} has rolled two doubles in a row. One more and they go straight to jail.`;
      log(warn);
      toast("⚠️ One more double and you go to jail",'warn');
      showActionEvent("doublewarn",p,{titleEn:"DOUBLE STREAK",detailEn:"One more double sends you to jail",icon:"⚠️",tone:"red",duration:1600});
    }
    if(isDouble)renderPlayers();
  }
  animateMove(p,total,()=>landPlayer(p));
}

/* Last-resort completion of a tile action.

   A turn only moves on through completeTileAction, and that is the one call
   every exit from a dialog has to make. Bots get a 1s watchdog because
   nothing else waits for them. Humans used to get none at all, so a dialog
   dismissed by any path that forgot the call left the turn parked in
   TILE_ACTION forever: Roll Dice needs WAITING_FOR_ROLL, so nothing on screen
   could be pressed and the game looked dead until a reload.

   The delay is long enough that a dialog the player is still reading is never
   taken away from them. The guard is what makes this safe rather than the
   delay: it only fires when the game state still says a tile action is
   pending AND no dialog is on screen, so it rescues a stranded turn and never
   interrupts a real one. */
const HUMAN_TILE_ACTION_TIMEOUT=45000;
let tileActionSeq=0;
function scheduleTileActionSafety(p){
  if(!p)return;
  const delay=p.human?HUMAN_TILE_ACTION_TIMEOUT:1000;
  const localRun=runId, mySeq=tileActionSeq, myTurn=turn;
  const timer=setTimeout(()=>{
    botTimers.delete(timer);
    whenRunning(()=>{
      if(!validRun(localRun)||state===STATES.GAME_OVER)return;
      // A later tile action supersedes this watchdog. A double can put the same
      // player back into TILE_ACTION while an earlier watchdog is still
      // counting, and firing the stale one would skip the action in front of
      // the player.
      if(mySeq!==tileActionSeq||turn!==myTurn)return;
      // On the host, a remote player's dialog is rendered on that player's own
      // screen, so there is nothing here to rescue and the timer must stay out
      // of it: the host would cut the other player off mid-turn.
      if(mp.active&&mp.host&&!mpIsLocalPlayer(p))return;
      // What matters is whether the player can see something to act on, so ask
      // the DOM rather than the modalOpen flag. The flag and the markup can
      // disagree - a dialog removed by something that did not reset the flag
      // leaves the turn pending with nothing on screen and nothing to click,
      // which is exactly the state this has to rescue.
      if(modalRoot&&modalRoot.querySelector(".modal-bg"))return;
      if(validTurn(p)&&state===STATES.TILE_ACTION){
        log(`${playerLabel(p)} — action completed by safety fallback.`);
        completeTileAction(p);
      }
    });
  },delay);
  botTimers.add(timer);
}

function landPlayer(p){
  if(!validTurn(p)||state!==STATES.MOVING)return;
  setState(STATES.TILE_ACTION);
  // Every player, not just the bots: this is the net for a turn that nothing
  // else is going to finish. See scheduleTileActionSafety.
  tileActionSeq++;
  scheduleTileActionSafety(p);
  const t=TILES[p.pos];
  if(!t){completeTileAction(p);return;}
  log(`${playerLabel(p)} landed on "${tileLabel(t)}".`);
  onTileLand(p);
}

function onTileLand(p){
  if(!validTurn(p)||state!==STATES.TILE_ACTION)return;
  updateFastPace();
  const t=TILES[p.pos];if(!t){completeTileAction(p);return;}
  if(t.type==="tax"){
    // Income Tax honours the room's tax mode (flat or a percent of current
    // cash); Luxury Tax always stays at its printed amount.
    const owed=(t.id===4&&gameSettings.incomeTaxMode==="percent")?Math.max(0,Math.floor(p.money*gameSettings.incomeTaxPercent/100)):t.amount;
    requirePayment(p,owed,null,`Income tax · ${tileLabel(t)}`,settled=>{
      if(settled){playTaxSfx();log(`${playerLabel(p)} pays $${owed} tax.`);const pooled=addVacationCash(owed);if(pooled)log(`$${pooled} added to the Vacation Cash fund.`);toast(`💸 ${playerLabel(p)} −$${owed}`,'warn');showActionEvent("tax",p,{titleEn:"TAX PAID",detailEn:`${tileLabel(t)} · mandatory payment`,amount:-owed,icon:"💸",tone:"red",duration:1550});}
      renderPlayers();
      completeTileAction(p);
    });
    return;
  }
  // Vacation can collect taxes and jail fines in the optional room pot.
  if(t.id===20&&gameSettings.freeParkingPot&&freeParkingPotAmount>0){
    const pot=freeParkingPotAmount;freeParkingPotAmount=0;p.money+=pot;renderVacationPot();SFX.income();
    log(`${playerLabel(p)} lands on Vacation and collects the $${pot} pot.`);
    showActionEvent("vacation",p,{titleEn:"VACATION",detailEn:"Collected the vacation pot",amount:pot,icon:"🏝️",tone:"green",duration:1600});
    renderPlayers();
  }
  if(t.type==="gotojail"){sendToJail(p);completeTileAction(p);return;}
  if(t.type==="chance"||t.type==="chest"){drawCard(p,t);return;}
  if(["prop","station","util"].includes(t.type)){
    if(t.owner==null){
      if(p.human){showBuyModal(p,t);return;}
      botBuyDecision(p,t);
      return;
    }
    if(t.owner===p.id){completeTileAction(p);return;}
    const owner=players[t.owner],rent=calcRent(t);
    if(rent>0&&owner&&!owner.bankrupt){
      requirePayment(p,rent,owner.id,`Rent · ${tileLabel(t)}`,settled=>{
        if(settled){SFX.rentPay();log(`${playerLabel(p)} pays $${rent} rent to ${playerLabel(owner)}.`);toast(`🏠 ${playerLabel(p)} → ${playerLabel(owner)}  $${rent}`,'warn');showActionEvent("rent",p,{titleEn:"RENT PAID",detailEn:`To ${playerLabel(owner)} · ${tileLabel(t)}`,amount:-rent,icon:"🏠",tone:"red",duration:1500});showRentIncome(owner,p,rent,t);}
        renderPlayers();
        completeTileAction(p);
      });
      return;
    }
    log(`${playerLabel(p)} landed on a mortgaged property — rent is $0.`);
    renderPlayers();completeTileAction(p);return;
  }
  completeTileAction(p);
}
window.onTileLand=onTileLand;

// validTurn() rejects bankrupt players, so a player who goes bankrupt during
// their own turn needs a dedicated path to hand the turn on (or end the game).
function finishBankruptTurn(p){
  if(!p||!p.bankrupt||players[turn]!==p||state===STATES.GAME_OVER||modalOpen)return false;
  extraTurnPending=false;setState(STATES.TURN_END);renderTokens();renderPlayers();saveGame();
  if(!maybeEndGame())nextTurn();
  return true;
}
function completeTileAction(p){
  if(p?.bankrupt){finishBankruptTurn(p);return;}
  if(!validTurn(p)||state!==STATES.TILE_ACTION||modalOpen)return;setState(STATES.TURN_END);renderTokens();renderPlayers();saveGame();
  if(maybeEndGame())return;
  if(extraTurnPending&&!p.bankrupt){if(!p.human)extraTurnPending=false;setState(STATES.WAITING_FOR_ROLL);updateBadge();saveGame();if(mp.active&&mp.host)mpCommitState("extra-turn",true);if(!p.human)scheduleBotAction(p,()=>beginTurnRoll(p,false),350);return;}
  extraTurnPending=false;
  if(p.human){if(mp.active&&mp.host)mpCommitState("turn-end",true);return;}
  nextTurn();
}
function endTurn(p,confirmed=false){
  if(p?.bankrupt){finishBankruptTurn(p);return;}
  if(!validTurn(p))return;setState(STATES.TURN_END);renderTokens();renderPlayers();saveGame();if(maybeEndGame())return;extraTurnPending=false;
  if(p.human&&!confirmed){if(mp.active&&mp.host)mpCommitState("turn-end",true);return;}
  nextTurn();
}
function nextTurn(){
  if(state===STATES.GAME_OVER||!players.length||modalOpen)return;
  const previousTurn=turn;
  let guard=0;
  while(guard<players.length){
    turn=(turn+1)%players.length;guard++;
    if(players[turn]&&!players[turn].bankrupt&&!players[turn].left)break;
  }
  totalTurns++;
  if(turn<=previousTurn)completedRounds++;
  updateFastPace();
  if(guard>=players.length&&players[turn]?.bankrupt){showGameOver(null);return;}
  if(!alive().length){showGameOver(null);return;}
  setState(STATES.WAITING_FOR_ROLL);renderTokens();renderPlayers();updateBadge();saveGame();
  // Push the turn transition as a tiny realtime event, then one authoritative snapshot.
  if(mp.active&&mp.host){
    const np=currentPlayer();
    mpRealtimeEvent("END_TURN",{previousPlayerIndex:previousTurn,nextPlayerIndex:np?.id??turn,previousPlayerId:players[previousTurn]?.mpClientId||null,nextPlayerId:np?.mpClientId||null});
    mpCommitState("next-turn",true);
  }
  const p=currentPlayer();
  if(p&&!p.human&&!p.bankrupt)scheduleBotAction(p,()=>beginBotTurn(p),350);
}
