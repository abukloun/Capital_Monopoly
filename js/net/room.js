"use strict";
async function mpConnect(room,host,name,restoreSession=false){
  let epoch;
  try{
    const code=String(room||mpRandomCode()).toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6)||mpRandomCode();
    const autoCopyPromise=(host&&!restoreSession)?mpCopyText(code):null;
    if(restoreSession){
      try{
        const sess=mpReadSession();
        if(sess&&sess.clientId&&sess.room===code)mp.clientId=sess.clientId;
        if(sess&&sess.joinedAt)mp.joinedAt=sess.joinedAt;
      }catch(_){}
    }
    mpTeardownTransport();
    epoch=mp.transportEpoch;mp.connecting=true;
    mp.room=code;mp.host=!!host;mp.localName=(name||"Player").trim().slice(0,16)||"Player";
    // Remembering the room here is what puts "return to room ABC123" back on
    // the menu, which together with the server copy is a real way back into a
    // game whose host has gone.
    profileRememberRoom(code);
    profileSet({name:mp.localName});
    if(!restoreSession||!mp.joinedAt)mp.joinedAt=Date.now();
    mp.active=true;mp.connected=false;mp.snapshotSeq=0;mp.lastAppliedSeq=0;mp.pendingSnapshotSeq=0;mp.realtimeStateSeq=0;mp.lastRealtimeStateSeq=0;mpEventSeq=0;mp.lastModalSig="";mpPendingTrade=null;mpLastTradeId=null;mp.members=host?[{clientId:mp.clientId,name:mp.localName,host:true,joinedAt:mp.joinedAt}]:[];
    mp.packetSeq=0;mp.lastPacketSeq=0;mp.authorityTerm=0;mp.matchId="";mp.latestSnapshot=null;mp.startedMatch=null;
    mp.transportSession=Date.now().toString(36)+Math.random().toString(36).slice(2);mp.actionSeqs=new Map();
    // A host coming back from a stored session may no longer be the authority.
    // Flag it before subscribing, so the SUBSCRIBED handler stands aside.
    mp.restorePending=!!host;
    mp.lastTickAt=0;
    mp.authoritySettled=false;
    mp.hostId=host?mp.clientId:null;
    mpStopHostWatch();
    mpPersistSession();
    // Render a responsive lobby immediately. Supabase auth and realtime
    // subscription can take several seconds on a cold start; never leave the
    // player staring at the menu while those requests are in flight.
    mpShowLobby({connecting:true});
    await mpEnsureSupabaseAuth();
    const remainsOwner=await mpRetryTransientSupabase(()=>mpEnsureRoomMembership(host,restoreSession),3);
    mpSecureRoomAuth=remainsOwner!=="legacy";
    if(remainsOwner===false){
      mp.host=false;mp.restorePending=false;mp.hostId=null;mp.members=[];mpPersistSession();
    }
    if(epoch!==mp.transportEpoch||!mp.active)return false;
    if(mpSecureRoomAuth)await mpRetryTransientSupabase(()=>mpSecRegister(),3);
    else{mpSec.mode="legacy";mpSec.room=mpServerRoomCode();}
    if(epoch!==mp.transportEpoch||!mp.active)return false;
    await mpSubscribeWithRetry(3);
    if(epoch!==mp.transportEpoch||!mp.active)return false;
    if(mp.host){
      mpRefreshMembersFromPresence(false);
      let serverState=null;
      if(mp.restorePending){
        serverState=restoreSession?await mpServerLoadState():null;
        if(!mp.active||epoch!==mp.transportEpoch)return false;
        mp.restorePending=false;
        if(mpServerClaimsAnotherHost(serverState)&&mpPresentClientIds().includes(String(serverState.hostClientId))){
          // Authority was inherited while this host was away. Stand down and
          // join as a guest, so its state cannot overwrite the live game.
          mp.host=false;
          mp.hostId=String(serverState.hostClientId);
          mp.authorityTerm=Number(serverState.authorityTerm)||0;
          mp.channel?.track(mpLocalPresence()).catch(()=>{});
          mpPersistSession();
          log("This game is now hosted by another player.");
          toast("Another player is hosting this game.","warn");
          setTimeout(()=>{if(mp.active&&!mp.host&&mp.connected)mpSend({kind:"join",member:mpLocalPresence(),wantSnapshot:true});},300);
          return true;
        }
      }
      mp.hostId=mp.clientId;
      if(restoreSession){
        const local=mpReadHostState();
        const saved=[local,serverState].filter(mpServerStateUsable).sort((a,b)=>(Number(b.authorityTerm)||0)-(Number(a.authorityTerm)||0)||(Number(b.seq)||0)-(Number(a.seq)||0))[0];
        if(saved){
          mp.authorityTerm=(Number(saved.authorityTerm)||0)+1;
          mpRestoreAuthority(saved);
          mpSend({kind:"hostClaim",clientId:mp.clientId,previousHostId:saved.hostClientId,term:mp.authorityTerm});
          mpStartRealtimeHeartbeat();mpPublishSnapshot(true);
          toast("Multiplayer session restored after refresh.","good");
          return true;
        }
      }
      // The host came back in a browser with no local mirror, or cleared it.
      // The server copy can still bring the room back, so an empty lobby is
      // only shown once we know there is nothing to restore.
      mpShowLobby();mpStartRealtimeHeartbeat();
      if(autoCopyPromise)autoCopyPromise.catch(()=>{});
      return true;
    }
    // SUBSCRIBED handler sends JOIN. Keep a second JOIN shortly afterwards
    // because a host can subscribe a fraction earlier than the client presence sync.
    setTimeout(()=>{if(mp.active&&!mp.host&&mp.connected)mpSend({kind:"join",member:mpLocalPresence(),wantSnapshot:true});},350);
    setTimeout(()=>{if(mp.active&&!mp.host&&mp.connected&&players.length<=1)mpSend({kind:"join",member:mpLocalPresence(),wantSnapshot:true});},1500);
    // Last resort after the join retries: if nobody sent us a game by now,
    // either the host is gone or we are reloading into a live room. The
    // stored copy is the only way back in that case.
    setTimeout(()=>{if(mp.active&&!mp.host)mpTryServerRestore("guest-join");},2600);
    return true;
  }catch(e){
    if(epoch!==mp.transportEpoch)return false;
    console.error("CAPITAL Supabase multiplayer connect",e);
    mpTeardownTransport();mp.host=false;mp.room="";
    // Show it. The toast this replaces was gone within three seconds and left
    // the menu indistinguishable from never having typed a code at all.
    mpConnectionFailed(room,name,host,e);
    return false;
  }finally{
    if(epoch===mp.transportEpoch)mp.connecting=false;
  }
}
// Presence establishes the host before authoritative messages are accepted.
function mpSenderIsHost(sid){
  sid=String(sid||"");
  if(!sid)return false;
  if(mp.hostId)return String(mp.hostId)===sid;
  const flagged=(mp.members||[]).filter(m=>m&&m.host);
  return flagged.some(m=>String(m.clientId)===sid)&&mpSecMayBeHost(sid);
}
function mpHandle(msg){
  if(!mp.active||!msg||!msg.kind)return;
  if(msg._capitalRoom&&msg._capitalRoom!==mp.room)return;
  const authoritative=["start","snapshot","stateTick","realtimeEvent","actionEvent","lobby"].includes(msg.kind);
  if(authoritative){
    if(mp.host)return;
    if(!mp.hostId){
      mpRefreshMembersFromPresence(false);
      if(mpSenderIsHost(msg._capitalSender))mp.hostId=String(msg._capitalSender);
    }
    if(!mpSenderIsHost(msg._capitalSender))return;
    const term=Number(msg._capitalTerm)||0;
    if(term<mp.authorityTerm)return;
    if(term>mp.authorityTerm){mp.authorityTerm=term;mp.lastPacketSeq=0;mp.lastAppliedSeq=0;mp.lastRealtimeStateSeq=0;}
    if(mp.matchId&&msg._capitalMatch&&msg._capitalMatch!==mp.matchId&&msg.kind!=="start")return;
    const packet=Number(msg._capitalSeq)||0;
    const visual=msg.kind==="actionEvent"||(msg.kind==="realtimeEvent"&&msg.event?.type==="LOG");
    // Broadcast acknowledgements may complete in a different order. A newer
    // snapshot must not swallow a rent notification that was already sent.
    if(visual&&packet){
      if(!mp.seenVisuals)mp.seenVisuals=new Set();
      const key=String(msg._capitalSender)+"|"+term+"|"+packet;
      if(mp.seenVisuals.has(key))return;
      mp.seenVisuals.add(key);
      if(mp.seenVisuals.size>128)mp.seenVisuals.delete(mp.seenVisuals.values().next().value);
    }else{
      if(packet&&packet<=mp.lastPacketSeq){if(msg.kind==="snapshot"&&Number(msg.snapshot?.seq)>mp.lastAppliedSeq)mpRequestSync();return;}
      if(packet)mp.lastPacketSeq=packet;
    }
    if(msg._capitalMatch)mp.matchId=String(msg._capitalMatch);
    mp.lastTickAt=Date.now();
  }
  if(msg.kind==="action"&&mp.matchId&&msg._capitalMatch&&msg._capitalMatch!==mp.matchId)return;
  if(msg.kind==="action"&&msg._capitalSeq){
    const key=String(msg._capitalSender||""),seq=Number(msg._capitalSeq)||0;
    const requestKey=key+"|"+String(msg._capitalSession||"");
    if(seq<=(mp.actionSeqs?.get(requestKey)||0))return;
    if(!mp.actionSeqs)mp.actionSeqs=new Map();
    mp.actionSeqs.set(requestKey,seq);
    if(mp.actionSeqs.size>64)mp.actionSeqs.delete(mp.actionSeqs.keys().next().value);
  }
  if(msg.kind==="join"&&mp.host){
    const incoming=msg.member;
    if(!incoming?.clientId||incoming.clientId===mp.clientId)return;
    if(String(incoming.clientId)!==String(msg._capitalSender||""))return;
    mpRefreshMembersFromPresence(false);
    if(!mp.members.some(m=>m.clientId===incoming.clientId)&&mp.members.length<8)mp.members.push({...incoming,host:false});
    mp.members=mpMembersSorted();
    mpSend({kind:"lobby",members:mp.members});
    // A late or repeated JOIN must not reopen the lobby over a running game
    // (it blocks Roll Dice and its Start button would restart the match).
    if(!mpGameRunning())mpShowLobby();
    if(msg.wantSnapshot&&players.length>1)mpPublishSnapshot(true);
    return;
  }
  if(msg.kind==="lobby"){
    mp.members=mpMembersSortedFrom(msg.members);
    const hostMember=mp.members.find(m=>m&&m.host&&m.clientId);
    if(hostMember&&!mp.hostId)mp.hostId=String(hostMember.clientId);
    if(!mpGameRunning())mpShowLobby();
    return;
  }
  if(msg.kind==="syncRequest"&&mp.host){if(players.length>1)mpPublishSnapshot(true);return;}
  if(msg.kind==="lobbySettings"&&!mp.host){
    // Rules are the host's property. Guests apply them verbatim while the room
    // is in the lobby and can never write them: this branch is read-only, and
    // once a game is running the settings are locked everywhere.
    if(!mpSenderIsHost(msg._capitalSender))return;
    if(mpGameRunning())return;
    applyGameSettings(msg.settings);
    if(modalKind==="mpLobby")mpShowLobby();
    return;
  }
  if(msg.kind==="stateTick"&&!mp.host){
    // The host's heartbeat is what everyone else watches to notice it died.
    // Only the host sends these, so the sender is the authority - and knowing
    // which client that is lets the election exclude it instead of waiting for
    // presence to notice the corpse.
    mp.lastTickAt=Date.now();
    mpStartHostWatch();
    const st=msg.state||{};const seq=Number(st.seq)||0;
    if(seq&&seq<=mp.lastRealtimeStateSeq)return;if(seq)mp.lastRealtimeStateSeq=seq;
    if(mp.latestSnapshot){
      const full=mp.latestSnapshot;
      // Heartbeats carry newer animation/auction timing, but not tiles/modal
      // decisions; only merge when they describe the same full revision.
      if(Number(st.snapshotSeq)===Number(full.seq)){
        full.state=st.state;full.turn=st.turn;full.movement=st.movement;
        full.pendingRoll=st.pendingRoll;full.auction=st.auction;
        full.lastDice=st.lastDice;full.lastRollTotal=st.lastRollTotal;
      }
    }
    if(!players.length||mp.awaitingSnapshot||Number(st.snapshotSeq)>mp.lastAppliedSeq)mpRequestSync();
    if(Array.isArray(st.players)){const byId=new Map(st.players.map(x=>[Number(x.id),x]));players.forEach(p=>{const x=byId.get(Number(p.id));if(!x)return;p.pos=Number(x.pos)||0;p.money=Number(x.money)||0;p.bankrupt=!!x.bankrupt;p.inJail=!!x.inJail;p.jailAttempts=Number(x.jailAttempts)||0;p.getOutCards=Number(x.getOutCards)||0;p.doubles=Number(x.doubles)||0;});}
    turn=Number(st.turn)||0;state=st.state||state;extraTurnPending=!!st.extraTurnPending;lastRollTotal=Number(st.lastRollTotal)||0;if(Array.isArray(st.lastDice))lastDice=st.lastDice.slice(0,2);
    const movement=st.movement&&st.movement.playerId!=null?st.movement:null;if(movement){const same=mpRemoteMovement&&mpRemoteMovement.id===movement.id;if(!same)startRemoteMovement(movement);}else if(mpRemoteMovement&&state!==STATES.MOVING)finishRemoteMovement(true);
    if(st.auction&&st.auction.tileId!=null){const at=TILES[Number(st.auction.tileId)];if(at){const nextTurnPlayer=players.find(x=>x&&x.id===st.auction.turnPlayerId)||currentPlayer();if(!activeAuction||activeAuction.tile?.id!==at.id){activeAuction={tile:at,turnPlayer:nextTurnPlayer,currentBid:Number(st.auction.currentBid)||0,highestBidder:st.auction.highestBidder==null?null:Number(st.auction.highestBidder),clockSeq:Number(st.auction.clockSeq)||0,closed:false,endsAt:performance.now()+Math.max(0,Number(st.auction.remainingMs)||0),lastBidAt:performance.now(),history:Array.isArray(st.auction.history)?st.auction.history:[],bots:[],botTimers:new Set(),rafIds:new Set()};renderAuction(activeAuction);}else{activeAuction.turnPlayer=nextTurnPlayer;activeAuction.currentBid=Number(st.auction.currentBid)||0;activeAuction.highestBidder=st.auction.highestBidder==null?null:Number(st.auction.highestBidder);const clockSeq=Number(st.auction.clockSeq)||0;/* The clock is RE-SEEDED only when a bid actually re-armed it, not corrected on every packet. Re-basing it from each snapshot makes the bar twitch once per snapshot - the correction is about as big as the gap between snapshots - and none of it is real drift: both clocks started from the same remainingMs, and latency does not grow over the seconds an auction lasts. The digits and the bid buttons still update from every packet; only the clock is left alone. */if(clockSeq!==activeAuction.clockSeq){activeAuction.clockSeq=clockSeq;activeAuction.endsAt=performance.now()+Math.max(0,Number(st.auction.remainingMs)||0);}activeAuction.history=Array.isArray(st.auction.history)?st.auction.history:[];syncAuctionModal(activeAuction,modalRoot.querySelector(".auction-live-bg"));}}}else if(activeAuction&&!mp.host){activeAuction=null;mpStopAuctionClock();if(modalKind==="auction"){modalRoot.innerHTML="";modalOpen=false;modalKind=null;}}
    renderPlayers();if(state!==STATES.ROLLING)renderDice();updateBadge();return;
  }
  if(msg.kind==="realtimeEvent"&&!mp.host){
    const ev=msg.event||{};
    // Do not advance lastAppliedSeq here. The following authoritative snapshot
    // is allowed to carry exactly this sequence and must be applied.
    if(ev.type==="DICE_ROLLED"){const rp=players.find(x=>x&&x.mpClientId===ev.playerId)||players.find(x=>x&&x.id===Number(ev.playerIndex));if(rp){turn=rp.id;state=STATES.ROLLING;lastDice=[Number(ev.d1)||1,Number(ev.d2)||1];lastRollTotal=lastDice[0]+lastDice[1];updateBadge();}animateDice(Number(ev.d1)||1,Number(ev.d2)||1,()=>{});return;}
    if(ev.type==="PLAYER_MOVED"){
      const movement=ev.movement;
      if(movement&&movement.playerId!=null){
        const rp=players.find(x=>x&&x.mpClientId===movement.playerId)||players.find(x=>x&&x.id===Number(movement.playerIndex));
        if(rp){
          turn=rp.id;state=STATES.MOVING;
          // Same rule as the snapshot path: a repeat of the movement already
          // being animated must not restart it. The host publishes a snapshot
          // right after this event and again on every tick, so without the id
          // check a guest re-entered the walk several times per second and the
          // piece only ever appeared to jump to its destination.
          const already=mpRemoteMovement&&mpRemoteMovement.id===String(movement.id);
          if(!already)startRemoteMovement(movement);
          updateBadge();
        }
      }
      return;
    }
    if(ev.type==="PLAYER_MOVE_FINISHED"){const rp=players.find(x=>x&&x.mpClientId===ev.playerId)||players.find(x=>x&&x.id===Number(ev.playerIndex));if(rp){rp.pos=((Number(ev.toPos)||0)%40+40)%40;turn=rp.id;state=STATES.TILE_ACTION;if(mpRemoteMovement)finishRemoteMovement(true);else{renderTokens();renderPlayers();updateBadge();}updateBadge();}return;}
    if(ev.type==="END_TURN"){const np=players.find(x=>x&&x.mpClientId===ev.nextPlayerId)||players.find(x=>x&&x.id===Number(ev.nextPlayerIndex));if(np&&!np.bankrupt){turn=np.id;state=STATES.WAITING_FOR_ROLL;extraTurnPending=false;if(modalKind!=="auction"&&modalKind!=="gameover"){modalRoot.innerHTML="";modalOpen=false;modalKind=null;}updateBadge();}return;}
    if(ev.type==="AUCTION_STARTED"||ev.type==="AUCTION_BID"||ev.type==="AUCTION_FINISHED"||ev.type==="PROPERTY_BOUGHT")return;
    if(ev.type==="LOG"&&typeof ev.message==="string"){gameLog.push(ev.message);if(gameLog.length>80)gameLog=gameLog.slice(-80);const ul=document.getElementById("eventlog");if(ul){const li=document.createElement("li");li.textContent=localizeLog(ev.message);ul.insertBefore(li,ul.firstChild);while(ul.children.length>80)ul.removeChild(ul.lastChild);}const q=document.getElementById("quickLog");if(q)q.textContent=localizeLog(ev.message);return;}
    if(ev.type==="STATE_SYNC"&&ev.snapshot){mpApplySnapshot(ev.snapshot);return;}
    return;
  }
  if(msg.kind==="start"){
    if(mpGameRunning()&&mp.startedMatch===mp.matchId)return;
    mp.startedMatch=mp.matchId;mp.lastAppliedSeq=0;mp.lastRealtimeStateSeq=0;
    mp.pendingStart=Array.isArray(msg.members)?mpMembersSortedFrom(msg.members):[];mp.members=mp.pendingStart;
    applyGameSettings(msg.settings);
    clearModal();startGame(msg.startingMoney);return;
  }
  if(msg.kind==="action"&&mp.host){
    // The actor is named inside the message, so it has to agree with who actually
    // sent it. Otherwise any room member could replay another player's clientId
    // (it is visible in every snapshot) and act on their turn.
    if(String(msg._capitalSender||"")!==String(msg.playerId||""))return;
    mpExecuteAction(msg);return;
  }
  if(msg.kind==="actionEvent"&&!mp.host){const ev=msg.event||{};const p=players.find(x=>x&&x.id===msg.playerId)||null;if(p)showActionEvent(ev.kind||"event",p,ev);return;}
  if(msg.kind==="snapshot"&&!mp.host){
    if(!mpServerStateUsable(msg.snapshot))return;
    if(mp.hostId&&String(msg._capitalSender||"")!==String(mp.hostId))return;
    if(!mp.hostId&&msg._capitalSender)mp.hostId=String(msg._capitalSender);
    mp.lastTickAt=Date.now();mp.awaitingSnapshot=false;mp.lastFullSyncAt=Date.now();
    if(mp.resyncTimer){clearTimeout(mp.resyncTimer);mp.resyncTimer=null;}
    mpApplySnapshot(msg.snapshot);return;
  }
  if(msg.kind==="hostClaim"){
    const cid=String(msg.clientId||"");
    if(!cid||cid===mp.clientId)return;
    // A claim only counts when the sender is the claimant and is actually in this
    // room; a made-up low id could otherwise force the real host to step down.
    if(String(msg._capitalSender||"")!==cid||!mpPresentClientIds().includes(cid))return;
    const term=Number(msg.term)||0;
    const reconnect=cid===mp.hostId&&term>mp.authorityTerm;
    if(term<mp.authorityTerm||(!reconnect&&mpElectedHostId(msg.previousHostId)!==cid))return;
    // Authority is now established, whoever won. Stop electing, or a second
    // client that also decided it was elected would claim as well and the room
    // would end up with two hosts publishing divergent snapshots.
    mp.authoritySettled=false;
    mpStopHostWatch();
    // Residual race: two clients elected at the same instant. The lower id
    // wins, so both sides converge on the same host without further messages.
    mp.authorityTerm=term;
    if(mp.host)mpStepDownHost(cid);
    mp.hostId=cid;mp.lastAppliedSeq=0;mp.lastRealtimeStateSeq=0;mp.lastPacketSeq=0;
    mp.lastTickAt=Date.now();mpStartHostWatch();mpRequestSync();
    return;
  }
  if(msg.kind==="leave"&&mp.host){
    if(String(msg.clientId||"")!==String(msg._capitalSender||""))return;
    mpRefreshMembersFromPresence(false);
    const leaver=String(msg.clientId||"");
    mp.members=mp.members.filter(m=>m.clientId!==leaver);
    mpSend({kind:"lobby",members:mp.members});
    if(gameWrap?.style.display==="block"&&players.length>1){
      // A deliberate exit from a running game drops that player from play and
      // can end it, so this is not just a lobby edit.
      try{(mp.channel&&mp.channel.presenceState)?(mp.channel.presence()||{}):{};}catch(_){}
      mpDropLeaverNow(leaver);
      mpPublishSnapshot(true);
    }else mpShowLobby();
    mpServerDropIfEmpty();
    return;
  }
}
function mpStartGame(){
  if(!mp.active||mp.connecting||!mp.connected||!mp.host||mpMembersSorted().length<2)return;
  mp.matchId=Date.now().toString(36)+"-"+mp.clientId;mp.authorityTerm=0;
  mp.members=mpMembersSorted();mp.pendingStart=mp.members;mpPersistSession();mpSend({kind:"start",members:mp.members,startingMoney:selectedStartingMoney,settings:gameSettings});clearModal();modalOpen=false;modalKind=null;startGame(selectedStartingMoney);
}
function mpLeaveRoom(){
  if(mp.active)mpSend({kind:"leave",clientId:mp.clientId});
  mpTeardownTransport(200);
  mp.host=false;mp.room="";mp.members=[];mp.pendingStart=null;mpPendingTrade=null;mpLastTradeId=null;mpClearSession();clearModal();modalOpen=false;modalKind=null;backToMenu();
  // Leaving on purpose means that room is not "where you were playing", so the
  // resume shortcut should stop offering it.
  profileForgetRoom();
  try{profileRenderResume();}catch(_){}
  try{syncActionPanel();}catch(_){}
}
function mpFlowClose(){
  closeGameSettingsLayer();
  const el=modalRoot?.querySelector("#capitalMpFlow");
  if(el)el.remove();
}
function mpFlowShell(title,subtitle,body,buttons){
  modalRoot.innerHTML=`<div class="modal-bg capital-mp-bg" id="capitalMpFlow"><div class="modal capital-mp-modal" style="max-width:430px">${title?`<div style="font-size:11px;letter-spacing:.16em;color:#8d9ab0;font-weight:900">${title}</div>`:""}${subtitle?`<h3 style="margin:7px 0 8px">${subtitle}</h3>`:""}<div>${body}</div><div class="modal-btns" style="margin-top:16px">${buttons}</div></div></div>`;
  modalOpen=true;modalKind="mpFlow";
}
/* What to say when a click arrives while a room is already open.

   Both buttons used to open with `if(mp.active)return;`, which is the correct
   decision - one client cannot hold two rooms - but it was made silently. The
   session is mirrored into localStorage as well as sessionStorage, so it
   outlives the tab, and the game replays it 250ms after every load. A player who
   had played a room once came back to a fresh page, was quietly dropped into
   that room again, and from then on every click on "Create game" or "Join by
   code" vanished with no message. Which browser reproduced it depended on
   whether that auto-rejoin had won the race against the click.

   So the guard now explains itself and offers the way out. */
function mpRoomActiveNotice(){
  const en=lang==="en";
  const room=mp.room?String(mp.room).toUpperCase():"";
  modalRoot.innerHTML=`<div class="modal-bg"><div class="modal" role="dialog" aria-modal="true">
    <h3>${"You are already in a room"}</h3>
    <p style="color:#9aa8ba;font-size:13px;margin:8px 0 4px">${`This browser is connected to room <b style="color:#f4c95d">${escapeHtml(room)}</b>. Leave it first, or use the code below to rejoin.`}</p>
    <div class="modal-btns" style="margin-top:18px">
      <button class="btn no" id="mpActiveCancel">${"Cancel"}</button>
      <button class="btn no" id="mpActiveLeave">${"Leave room"}</button>
      <button class="btn yes" id="mpActiveRejoin">${"Rejoin"}</button>
    </div></div></div>`;
  modalOpen=true;modalKind="mpActive";updateBadge();
  const close=()=>{clearModal();modalOpen=false;modalKind=null;};
  modalRoot.querySelector("#mpActiveCancel").onclick=close;
  modalRoot.querySelector("#mpActiveLeave").onclick=()=>{close();mpLeaveRoom();};
  // Rejoin uses the engine's own dialog, so it behaves like a normal join.
  modalRoot.querySelector("#mpActiveRejoin").onclick=()=>{close();mpShowLobby();};
}
function mpCreate(prefillName=""){
  if(mp.active){mpRoomActiveNotice();return;}
  const preset=(prefillName||document.getElementById("nickInput")?.value||"").trim().slice(0,16);
  const title="CREATE GAME";
  const subtitle="Choose your nickname";
  const label="Nickname";
  const next="Continue";
  const cancel="Cancel";
  mpFlowShell(title,subtitle,`<div class="mp-field"><label class="mp-label">${label}</label><input id="mpCreateName" class="mp-input" maxlength="16" autocomplete="nickname" value="${escapeHtml(preset)}" placeholder="${"Your nickname"}"></div><div class="mp-field"><label class="mp-label">${"Starting capital"}</label><select id="mpCreateStartingMoney" class="mp-input" aria-label="${"Starting capital"}"><option value="500">$500</option><option value="1000">$1000</option><option value="1500" selected>$1500</option><option value="2000">$2000</option><option value="3000">$3000</option></select></div><button class="btn no" id="mpLobbyPreview" type="button" style="width:100%;margin:4px 0 2px">Preview lobby · offline</button>`, `<button class="btn no" id="mpFlowCancel">${cancel}</button><button class="btn yes" id="mpFlowContinue">${next}</button>`);
  const input=modalRoot.querySelector("#mpCreateName");
  const moneySelect=modalRoot.querySelector("#mpCreateStartingMoney");
  if(moneySelect)moneySelect.value=String([500,1000,1500,2000,3000].includes(selectedStartingMoney)?selectedStartingMoney:1500);
  input?.focus();
  modalRoot.querySelector("#mpLobbyPreview")?.addEventListener("click",()=>{
    const previewName=(input?.value||preset||"Player").trim().slice(0,16)||"Player";
    const previewMoney=Number(moneySelect?.value)||selectedStartingMoney;
    mpShowLobby({preview:true,onPreviewClose:()=>{
      if([500,1000,1500,2000,3000].includes(previewMoney))selectedStartingMoney=previewMoney;
      mpCreate(previewName);
    }});
  });
  modalRoot.querySelector("#mpFlowCancel")?.addEventListener("click",()=>{closeGameSettingsLayer();clearModal();modalOpen=false;modalKind=null;});
  modalRoot.querySelector("#mpFlowContinue")?.addEventListener("click",()=>{
    const name=(input?.value||"").trim().slice(0,16);
    if(!name){input?.focus();toast("Enter a nickname.","warn");return;}
    const chosen=Number(moneySelect?.value)||1500;
    selectedStartingMoney=[500,1000,1500,2000,3000].includes(chosen)?chosen:1500;
    window.chosenStartingMoney=selectedStartingMoney;
    const room=mpRandomCode();
    mpFlowClose();
    mpConnect(room,true,name);
  });
  input?.addEventListener("keydown",e=>{if(e.key==="Enter")modalRoot.querySelector("#mpFlowContinue")?.click();if(e.key==="Escape")modalRoot.querySelector("#mpFlowCancel")?.click();});
}
function mpJoin(prefillRoom="",prefillName=""){
  if(mp.active){mpRoomActiveNotice();return;}
  const preset=(prefillName||document.getElementById("nickInput")?.value||"").trim().slice(0,16);
  const presetRoom=String(prefillRoom||"").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6);
  /* Already given a usable code AND a name: connect, do not ask again.

     The boot layer collects a room code and a nickname in its own form and then
     hands both to this function, so without this branch the player typed their
     friend's code, pressed Join, and got the identical form back with the code
     already filled in - twice, every time. That is indistinguishable from a
     game that will not let you in, and it is the exact thing players describe as
     "I enter the code and it still does not connect". */
  if(presetRoom.length===6&&preset){
    mpConnect(presetRoom,false,preset);
    return;
  }
  const title="JOIN GAME";
  const subtitle="Enter room code and nickname";
  const codeLabel="Room code";
  const nameLabel="Nickname";
  const join="Join";
  const cancel="Cancel";
  mpFlowShell(title,subtitle,`<div class="mp-field"><label class="mp-label">${codeLabel}</label><input id="mpJoinRoom" class="mp-input code-input" maxlength="6" autocomplete="off" value="${escapeHtml(presetRoom)}" placeholder="ABC123"></div><div class="mp-field"><label class="mp-label">${nameLabel}</label><input id="mpJoinName" class="mp-input" maxlength="16" autocomplete="nickname" value="${escapeHtml(preset)}" placeholder="${"Your nickname"}"></div>`, `<button class="btn no" id="mpFlowCancel">${cancel}</button><button class="btn yes" id="mpFlowContinue">${join}</button>`);
  const roomInput=modalRoot.querySelector("#mpJoinRoom"),nameInput=modalRoot.querySelector("#mpJoinName");
  (presetRoom?nameInput:roomInput)?.focus();
  modalRoot.querySelector("#mpFlowCancel")?.addEventListener("click",()=>{closeGameSettingsLayer();clearModal();modalOpen=false;modalKind=null;});
  modalRoot.querySelector("#mpFlowContinue")?.addEventListener("click",()=>{
    const room=(roomInput?.value||"").trim().toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6);
    const name=(nameInput?.value||"").trim().slice(0,16);
    if(room.length!==6){roomInput?.focus();toast("Enter the 6-character room code.","warn");return;}
    if(!name){nameInput?.focus();toast("Enter a nickname.","warn");return;}
    mpFlowClose();
    mpConnect(room,false,name);
  });
  roomInput?.addEventListener("input",()=>{roomInput.value=roomInput.value.toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6);});
  nameInput?.addEventListener("keydown",e=>{if(e.key==="Enter")modalRoot.querySelector("#mpFlowContinue")?.click();if(e.key==="Escape")modalRoot.querySelector("#mpFlowCancel")?.click();});
}
function mpSnapshot(){
  const turnPlayer=currentPlayer();
  const sharedModal = modalKind==="auction" || modalKind==="gameover";
  const turnBoundModal = modalKind==="buy" || modalKind==="jail" || modalKind==="card" || modalKind==="debt";
  let data=authoritativeModalData;
  if(!data&&modalKind==="buy"&&turnPlayer)data={kind:"buy",tileId:turnPlayer.pos,playerId:turnPlayer.id};
  if(!data&&modalKind==="jail")data={kind:"jail"};
  if(!data&&modalKind==="card"&&mpPendingCard)data={kind:"card",playerId:mpPendingCard.playerId,deck:mpPendingCard.card.deck,index:mpPendingCard.card.index};
  if(!data&&modalKind==="debt"&&mpPendingDebt)data={kind:"debt",playerId:mpPendingDebt.playerId,amount:mpPendingDebt.amount,creditorId:mpPendingDebt.creditorId,reason:mpPendingDebt.reason};
  return {
    seq:++mp.snapshotSeq,
    settings:gameSettings,freeParkingPot:freeParkingPotAmount,
    matchId:mp.matchId,authorityTerm:mp.authorityTerm,packetSeq:mp.packetSeq,
    decks:{chance:[...cardDecks.chance],chest:[...cardDecks.chest]},
    pendingDebt:mpPendingDebt?{playerId:mpPendingDebt.playerId,amount:mpPendingDebt.amount,creditorId:mpPendingDebt.creditorId,reason:mpPendingDebt.reason,continuation:mpPendingDebt.continuation||null}:null,
    pendingRoll:pendingRoll?{...pendingRoll}:null,
    players:players.map(p=>({...p})),
    tiles:TILES.map(t=>({id:t.id,owner:t.owner,houses:t.houses||0,hotel:!!t.hotel,mortgaged:!!t.mortgaged})),
    turn,state,lastRollTotal,lastDice:[...lastDice],extraTurnPending,completedRounds,totalTurns,fastPace,
    modalKind:(sharedModal||turnBoundModal)?(modalKind||null):null,
    // State only, never host markup. See authoritativeModalData.
    modalData:(modalKind!=="auction"&&(sharedModal||turnBoundModal))?data:null,
    modalOwnerClientId:(modalKind==="debt"&&mpPendingDebt?players[mpPendingDebt.playerId]:turnPlayer)?.mpClientId||null,
    movement:mpAuthoritativeMovement?{...mpAuthoritativeMovement}:null,
    logHistory:gameLog.slice(-80),
    auction:activeAuction&&!activeAuction.closed?{tileId:activeAuction.tile?.id,turnPlayerId:activeAuction.turnPlayer?.id??null,currentBid:activeAuction.currentBid,highestBidder:activeAuction.highestBidder,clockSeq:Number(activeAuction.clockSeq)||0,remainingMs:Math.max(0,(activeAuction.endsAt||performance.now())-performance.now()),history:activeAuction.history||[]}:null,
    trade:mpPendingTrade?{...mpPendingTrade,giveTileIds:[...(mpPendingTrade.giveTileIds||[])],getTileIds:[...(mpPendingTrade.getTileIds||[])]}:null,
    room:mp.room,
    // Who the authority was when this was written. A host that comes back
    // after its authority was inherited reads this and stands down instead of
    // publishing over the successor's game.
    hostClientId:mp.clientId
  };
}
function mpPublishSnapshot(force=false){
  if(!mp.active||!mp.host||!mp.connected)return;
  if(state===STATES.MOVING&&!force)return;
  if(force){if(mp.publishTimer){clearTimeout(mp.publishTimer);mp.publishTimer=null;}const snap=mpSnapshot();mpSend({kind:"snapshot",snapshot:snap});mpSaveHostState(snap);mpServerScheduleSave(snap);return;}
  if(mp.publishTimer){clearTimeout(mp.publishTimer);mp.publishTimer=null;}
  // Non-forced publishes are also sent immediately. The previous 120ms
  // debounce allowed state changes to piggyback on a later player action.
  const snap=mpSnapshot();mpSend({kind:"snapshot",snapshot:snap});mpSaveHostState(snap);mpServerScheduleSave(snap);
}
/* The 2D counterpart of cap3dFxFloat.
   Money moving is the one thing that has to be readable in both board views, and
   until now a floating amount only existed over the 3D board - in 2D the payer
   got a card and the landlord got nothing at all. */
function cap2dFxFloat(pl,amount){
  if(boardView!=="2d"||!pl||!amount)return;
  try{
    const at=tokenPoint(pl.pos);if(!at)return;
    const el=document.createElement("div");
    el.className="capital-float-amount "+(amount>0?"positive":"negative");
    el.textContent=(amount>0?"+$":"-$")+Math.abs(Math.round(amount));
    el.style.left=(at.x+TOKEN_W/2)+"px";
    el.style.top=(at.y-6)+"px";
    boardEl.appendChild(el);
    const born=performance.now(),localRun=runId;
    const cleanup=ts=>{if(!el.isConnected)return;if(!validRun(localRun)||ts-born>1400){el.remove();return;}scheduleFrame(cleanup);};
    scheduleFrame(cleanup);
  }catch(_){}
}
/* Money arriving, told from the receiver's side.

   Every other money event is reported against the player who caused it: rent
   paid, tax paid, a card payout. Rent is the exception - the landlord gains
   while somebody else is spending, so the card, the floating amount and the
   sound all landed on the payer, and the person who actually got paid watched
   their balance change in silence. Give them their own notice: a card, an
   amount over their piece in whichever board view is showing, and a flash on
   their row in the panel.

   The wording is built here, on whoever ran the payment, and travels inside the
   event - a guest that rebuilt it would not know who paid. */
function paintRentIndicator(pid){
  const row=playerRowEl(pid),entry=rentIndicators.get(pid);
  if(!row)return;
  row.classList.toggle("capital-gain",!!entry);
  const old=row.querySelector(".capital-rent-gain");
  if(!entry){old?.remove();return;}
  const parent=row.querySelector(".pr-name")||row;
  const badge=old||document.createElement("span");
  badge.className="capital-rent-gain";
  badge.textContent="+$"+entry.amount;
  if(badge.parentNode!==parent)parent.appendChild(badge);
}
function showRentIndicator(owner,amount){
  if(!owner||owner.bankrupt||!(Number(amount)>0))return;
  const old=rentIndicators.get(owner.id);
  if(old)clearTimeout(old.timer);
  const entry={amount:Math.round(amount),timer:null};
  rentIndicators.set(owner.id,entry);
  entry.timer=setTimeout(()=>{
    if(rentIndicators.get(owner.id)!==entry)return;
    rentIndicators.delete(owner.id);paintRentIndicator(owner.id);
  },2400);
  paintRentIndicator(owner.id);
}
function showRentIncome(owner,payer,amount,t){
  if(!owner||owner.bankrupt||!amount)return;
  const from=payer&&players[payer.id]?("From "+playerLabel(players[payer.id])):"Rent collected";
  showActionEvent("rent-in",owner,{titleEn:"RENT RECEIVED",detailEn:`${from} · ${tileLabel(t)}`,amount:amount,icon:"💰",tone:"green",duration:1500});
}
function remoteMovementPoint(tileId){return tokenPoint(tileId);}
function finishRemoteMovement(force=false){
  const rm=mpRemoteMovement;
  if(!rm)return;
  /* The authoritative "move finished" and the local walk are two clocks, and
     the authoritative one always wins the race: the guest starts walking only
     after the event arrives, so by the time the host declares the move over the
     guest has barely left the starting tile.

     Tearing the animation down at that point is why a remote piece TELEPORTED
     instead of walking - it appeared on its destination with no visible motion
     at all, which reads as "only the host's models move". So record that the
     game state has caught up and let the walk run out its last frames. The
     frame below does the real cleanup when it reaches the end. */
  if(!rm.done){
    if(!rm.settled){rm.settled=true;renderPlayers();updateBadge();}
    return;
  }
  dropRemoteMovement();
}
/* Unconditional teardown, for the cases where the walk really must not
   continue: a new movement replacing it, or the room going away. */
function dropRemoteMovement(){
  const rm=mpRemoteMovement;
  if(!rm)return;
  if(rm.raf)cancelWalkFrame(rm.raf);
  if(rm.el?.isConnected)rm.el.remove();
  const slot=cap3d.tokens.get(rm.p.id);
  if(slot)slot.animating=false;
  mpRemoteMovement=null;
  movingPlayerId=null;
  movingPieceEl=null;
  renderTokens();
  renderPlayers();
  updateBadge();
}
function startRemoteMovement(m){
  if(mp.host)return;
  if(mpRemoteMovement&&mpRemoteMovement.id===m.id)return;
  if(mpRemoteMovement)dropRemoteMovement();
  const p=players.find(x=>x&&x.mpClientId===m.playerId)||players.find(x=>x&&x.id===m.playerIndex);
  if(!p||!boardEl)return;
  const fromPos=((Number(m.fromPos)||0)%40+40)%40;
  const toPos=((m.toPos!=null?Number(m.toPos):(fromPos+(Number(m.steps)||0)))%40+40)%40;
  const el=makeMovingPiece(p);
  el.style.position="absolute";
  el.style.left="0px";el.style.top="0px";
  el.style.transform="translate3d(0,0,0)";
  movingPlayerId=p.id;
  movingPieceEl=el;
  boardEl.appendChild(el);
  renderTokens();
  const from=remoteMovementPoint(fromPos);
  if(!from){el.remove();movingPlayerId=null;movingPieceEl=null;return;}
  // Walk the same polyline the host walks, tile by tile. This used to ease a
  // straight line from `from` to `target`, which cut diagonally across the
  // board, so on a remote client the piece visibly left the perimeter.
  el.dataset.x=String(from.x);el.dataset.y=String(from.y);
  el.style.setProperty("transform",`translate3d(${from.x}px,${from.y}px,0)`,'important');
  // A zero-tile move (host sent one) must not walk at all: clamping to a
  // minimum of 1 step here would move the piece onto the next tile.
  const steps=((toPos-fromPos)%40+40)%40;
  const path=steps>0?tokenWalkPath(fromPos,steps,from.x,from.y):null;
  const target=path?path.last:from;
  const started=Date.now();
  // Start from local reception time. Using the host timestamp made a
  // 450ms movement arrive already finished whenever network latency was high.
  const duration=path?Math.max(1,Number(m.duration)||tokenWalkDuration(steps)):0;
  const rm={id:String(m.id),el,p,from,to:target,started,duration,raf:null,done:false,settled:false};
  const nodes=[];
  for(let i=0;i<=steps;i++)nodes.push(cap3dBoardXZ((fromPos+i)%40));
  const paint3d=progress=>{
    const slot=cap3d.tokens.get(p.id);
    if(!slot?.group)return;
    slot.animating=true;
    const distance=progress*steps,index=Math.min(Math.floor(distance),Math.max(0,steps-1));
    const a=nodes[index],b=nodes[Math.min(index+1,steps)],f=distance-index;
    slot.vis.x=a.x+(b.x-a.x)*f;slot.vis.z=a.z+(b.z-a.z)*f;
    slot.vis.tx=slot.vis.x;slot.vis.tz=slot.vis.z;slot.vis.init=true;
    slot.group.position.set(slot.vis.x,0.15,slot.vis.z);
  };
  paint3d(0);
  mpRemoteMovement=rm;
  // No walkable path (missing geometry, or a zero-tile move): settle the piece
  // on the destination and report the movement as finished, so the turn can
  // continue instead of leaving a frozen piece on the board.
  if(!path){
    el.style.setProperty("transform",`translate3d(${target.x}px,${target.y}px,0)`,'important');
    paint3d(1);rm.done=true;rm.raf=null;return;
  }
  const frame=()=>{
    if(mpRemoteMovement!==rm||!el.isConnected)return;
    const elapsed=Math.max(0,Date.now()-started);
    const t=Math.min(1,elapsed/duration);
    const e=t<0.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
    const pt=tokenWalkAt(path,e*path.length);
    paint3d(e);
    el.dataset.x=String(pt.x);el.dataset.y=String(pt.y);
    el.style.setProperty("transform",`translate3d(${pt.x}px,${pt.y}px,0)`,'important');
    if(t<1){rm.raf=scheduleWalkFrame(frame);return;}
    el.style.setProperty("transform",`translate3d(${target.x}px,${target.y}px,0)`,'important');
    rm.done=true;rm.raf=null;
    // The authoritative finish may already have arrived; if so this is where
    // the deferred cleanup happens.
    if(rm.settled)dropRemoteMovement();
  };
  rm.raf=scheduleWalkFrame(frame);
}

/* Redraw the guest's debt dialog on its own, without waiting for the next
   snapshot. Only needed for the bankruptcy confirmation, which is a local UI
   state: the two buttons that toggle it must answer immediately rather than
   sit dead for up to a third of a second until the next state tick rebuilt
   the dialog and threw the flag away.

   The signature is left alone deliberately. Clearing it would make the next
   snapshot rebuild the dialog from scratch and lose the confirmation the
   player just opened; leaving it means the repaint stands until something
   actually changed. Rebuilt through mpRenderModal, so this client still draws
   the dialog itself out of its own state and its own language. */
function mpRepaintDebtDialog(){
  try{
    const data=authoritativeModalData;
    if(!data||data.kind!=="debt")return;
    modalRoot.innerHTML=mpRenderModal(data);
    modalOpen=true;modalKind="debt";
    mpBindRemoteModalActions();
  }catch(_){}
}

function mpApplySnapshot(s){
  if(!mpServerStateUsable(s))return;
  const seq=Number(s.seq)||0;
  // A realtime event may announce the sequence of the snapshot that is
  // about to follow. It must NOT mark that snapshot as already applied.
  // Only an actual snapshot advances lastAppliedSeq.
  if(seq&&seq<=mp.lastAppliedSeq)return;
  if(seq&&mp.pendingSnapshotSeq&&seq<mp.pendingSnapshotSeq)return;
  if(seq){
    mp.lastAppliedSeq=seq;
    if(seq>=mp.pendingSnapshotSeq)mp.pendingSnapshotSeq=0;
  }
  mp.latestSnapshot=JSON.parse(JSON.stringify(s));
  if(s.matchId)mp.matchId=s.matchId;
  if(s.decks){
    cardDecks.chance=validDeck(s.decks.chance,CHANCE_CARDS)||cardDecks.chance;
    cardDecks.chest=validDeck(s.decks.chest,CHEST_CARDS)||cardDecks.chest;
  }
  players=s.players.map(p=>({...p}));
  turn=Number(s.turn)||0;
  state=s.state||STATES.WAITING_FOR_ROLL;
  lastRollTotal=Number(s.lastRollTotal)||0;
  lastDice=Array.isArray(s.lastDice)?s.lastDice.slice(0,2):[1,1];
  extraTurnPending=!!s.extraTurnPending;
  completedRounds=Number(s.completedRounds)||0;
  totalTurns=Number(s.totalTurns)||0;
  fastPace=!!s.fastPace;
  if(s.settings)applyGameSettings(s.settings);
  freeParkingPotAmount=Math.max(0,Math.round(Number(s.freeParkingPot)||0));
  renderVacationPot();
  if(Array.isArray(s.logHistory)){gameLog=s.logHistory.slice(-80);renderEventLog();}
  const map=new Map(s.tiles.map(t=>[Number(t.id),t]));
  TILES.forEach(t=>{const x=map.get(Number(t.id));if(x){t.owner=x.owner??null;t.houses=x.houses||0;t.hotel=!!x.hotel;t.mortgaged=!!x.mortgaged;}});
  menuScreen.style.display="none";setupScreen.style.display="none";gameWrap.style.display="block";
  if(!document.querySelector("#gameWrap .board > .tile"))buildBoard();
  renderDice();
  renderPlayers();
  updateBadge();

  // The movement object is part of the authoritative gameState. Clients
  // never change player.pos themselves; they only animate the visual token.
  const movement=s.movement&&s.movement.playerId!=null?s.movement:null;
  if(movement&&!mp.host){
    const same=mpRemoteMovement&&mpRemoteMovement.id===String(movement.id);
    if(!same)startRemoteMovement(movement);
  }else if(!movement&&!mp.host&&mpRemoteMovement){
    finishRemoteMovement(true);
  }
  if(!movement&&!mpRemoteMovement)renderTokens();
  // Tile geometry is invalidated by board builds, resize and view changes.

  // Auctions are shared state: every player may bid, but only the host can close/settle it.
  if(!mp.host){
    if(s.auction&&s.auction.tileId!=null){
      const at=TILES[Number(s.auction.tileId)];
      if(at){
        const nextTurnPlayer=players.find(x=>x&&x.id===s.auction.turnPlayerId)||currentPlayer();
        if(!activeAuction||activeAuction.tile?.id!==at.id){
          activeAuction={tile:at,turnPlayer:nextTurnPlayer,currentBid:Number(s.auction.currentBid)||0,highestBidder:s.auction.highestBidder==null?null:Number(s.auction.highestBidder),clockSeq:Number(s.auction.clockSeq)||0,closed:false,endsAt:performance.now()+Math.max(0,Number(s.auction.remainingMs)||0),lastBidAt:performance.now(),history:Array.isArray(s.auction.history)?s.auction.history:[],bots:[],botTimers:new Set(),rafIds:new Set()};
          modalRoot.innerHTML="";modalOpen=false;modalKind=null;mp.lastModalSig="";
          renderAuction(activeAuction);
          const clock=modalRoot.querySelector("#auctionClock");
          if(clock){
            mpStopAuctionClock();
            mp.auctionClockIsRaf=true;
            const gtick=()=>{
              // Ends by not rescheduling, so a closed dialog costs nothing and
              // nothing has to reach in here to stop it.
              if(!activeAuction||activeAuction.closed||!modalOpen||modalKind!=="auction"){mp.auctionTimer=null;return;}
              auctionPaintTimer(activeAuction,performance.now());
              mp.auctionTimer=requestAnimationFrame(gtick);
            };
            mp.auctionTimer=requestAnimationFrame(gtick);
          }
        }else{
          /* Same auction, later snapshot: update the open dialog in place.

             This block used to clear modalRoot and call renderAuction again on
             every snapshot. The guest threw away the dialog the stateTick
             handler had just updated in place and built a new one - which is
             what a guest sees as the auction window closing and reopening on
             every bid, while the host (who skips all of this) sees it steady.
             Two implementations of one update, and the destructive one ran last.

             renderAuction already reuses a live dialog, so all that is left is to
             copy the new numbers across and let it paint in place. The clock is
             re-seeded only when clockSeq says a bid re-armed it; re-basing it
             from every packet makes the bar twitch once per packet. The same
             reasoning, in the same words, is in the stateTick handler. */
          activeAuction.turnPlayer=nextTurnPlayer;
          activeAuction.currentBid=Number(s.auction.currentBid)||0;
          activeAuction.highestBidder=s.auction.highestBidder==null?null:Number(s.auction.highestBidder);
          const clockSeq=Number(s.auction.clockSeq)||0;
          if(clockSeq!==activeAuction.clockSeq){
            activeAuction.clockSeq=clockSeq;
            activeAuction.endsAt=performance.now()+Math.max(0,Number(s.auction.remainingMs)||0);
          }
          activeAuction.history=Array.isArray(s.auction.history)?s.auction.history:[];
          renderAuction(activeAuction);
        }
      }
    }else if(activeAuction){
      activeAuction=null;mpStopAuctionClock();
      if(modalKind==="auction"){modalRoot.innerHTML="";modalOpen=false;modalKind=null;mp.lastModalSig="";}
    }
  }

  // Turn-bound dialogs are rendered only for the player whose turn it is.
  // Shared dialogs (auction/game over) are visible to everyone.
  const isTurnBound = s.modalKind==="buy" || s.modalKind==="jail" || s.modalKind==="card" || s.modalKind==="debt";
  if(s.modalKind==="debt"&&s.modalOwnerClientId===mp.clientId&&s.modalData)lastRemoteDebtData={...s.modalData};
  if(!s.pendingDebt&&s.modalKind!=="debt"){debtDialogDismissed=false;lastRemoteDebtData=null;hideDebtResumeButton();}
  const shouldShowModal = !!s.auction || s.modalKind==="gameover" || (isTurnBound && s.modalOwnerClientId===mp.clientId&&!(s.modalKind==="debt"&&debtDialogDismissed));
  // Guests build their own game-over screen (their own place, working buttons)
  // instead of copying the host's HTML, whose buttons are not bound here.
  if(!mp.host&&s.modalKind==="gameover"){
    if(modalKind!=="gameover"){mp.lastModalSig="";const a=alive();showGameOver(a.length===1?a[0]:([...a].sort((x,y)=>(y.money||0)-(x.money||0))[0]||null));}
    return;
  }
  if(!s.auction){
    // Rebuild the dialog locally from the host's state. No host markup is
    // inserted into this document at any point.
    const data=shouldShowModal?(s.modalData||null):null;
    authoritativeModalData=data;
    const sig=data?mpModalSig(data):"";
    if(sig!==mp.lastModalSig || (!sig&&modalOpen&&modalKind!=="auction")){
      mp.lastModalSig=sig;
      const html=data?mpRenderModal(data):"";
      modalRoot.innerHTML=html;
      modalOpen=!!html;
      modalKind=html?(data.kind||s.modalKind||null):null;
      mpBindRemoteModalActions();
    }
  }
  if(!mp.host&&s.auction){modalKind="auction";modalOpen=true;}
  if(!s.auction&&modalKind==="auction"){activeAuction=null;mpStopAuctionClock();modalRoot.innerHTML="";modalOpen=false;modalKind=null;mp.lastModalSig="";}
  mpPendingTrade=s.trade?{...s.trade,giveTileIds:[...(s.trade.giveTileIds||[])],getTileIds:[...(s.trade.getTileIds||[])]}:null;
  try{refreshDevPlayers();}catch(_){}
  try{syncActionPanel();}catch(_){}
  if(!mp.host)syncMpTradeModal();
}
