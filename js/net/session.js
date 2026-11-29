"use strict";

/* ---------- Realtime multiplayer ---------- */
const mp = {
  active:false, host:false, room:"", clientId:("c_"+Math.random().toString(36).slice(2,10)),
  connecting:false, transportEpoch:0, subscribeTask:null, cancelSubscribe:null,
  resyncTimer:null, awaitingSnapshot:false, packetSeq:0, lastPacketSeq:0,
  matchId:"", authorityTerm:0, lastFullSyncAt:0,
  channel:null, members:[], pendingStart:null, lastSnapshot:"", lastModalSig:"", connected:false, publishTimer:null, auctionTimer:null, auctionClockIsRaf:false, snapshotSeq:0, lastAppliedSeq:0, pendingSnapshotSeq:0, realtimeStateSeq:0, lastRealtimeStateSeq:0, syncTimer:null, hostId:null, hostWatchTimer:null, claimTimer:null, lastTickAt:0, restorePending:false, authoritySettled:false
};
function mpLocalPlayer(){return players.find(p=>p&&p.mpClientId===mp.clientId)||null;}
function mpIsLocalPlayer(p){return !!(p&&mp.active&&p.mpClientId===mp.clientId);}
function mpIsTurnLocal(){const p=currentPlayer();return !mp.active ? !!p?.human : mpIsLocalPlayer(p);}
function mpTurnActionAllowed(p){return !!p&&(!mp.active ? p.human : mpIsLocalPlayer(p))&&validTurn(p);}
function mpRandomCode(){let s="";const a="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";for(let i=0;i<6;i++)s+=a[Math.floor(Math.random()*a.length)];return s;}
/* ---------- Multiplayer session persistence (survives page refresh) ----------
   Session (room/host/name/clientId) lives in sessionStorage (refresh-safe per
   tab) with a localStorage mirror. The host also persists the last
   authoritative snapshot so a host refresh can restore the game instead of
   killing the room. Guests rejoin and pull a fresh snapshot via wantSnapshot. */
const MP_SESSION_KEY="capital.mp.session.v1";
const MP_HOST_STATE_KEY="capital.mp.hoststate.v1";
function mpPersistSession(){
  try{
    if(!mp.room)return;
    const data={room:mp.room,host:!!mp.host,name:mp.localName||"Player",clientId:mp.clientId,joinedAt:mp.joinedAt||Date.now(),savedAt:Date.now()};
    const raw=JSON.stringify(data);
    try{sessionStorage.setItem(MP_SESSION_KEY,raw);}catch(_){}
    try{localStorage.setItem(MP_SESSION_KEY,raw);}catch(_){}
  }catch(_){}
}
function mpClearSession(){try{sessionStorage.removeItem(MP_SESSION_KEY);}catch(_){}try{localStorage.removeItem(MP_SESSION_KEY);}catch(_){}mpClearHostState();}
/* A stored session older than this is treated as history, not as somewhere the
   player still is. The localStorage mirror is what makes a stale session
   reachable days later, and replaying it then silently swallows every click on
   the multiplayer buttons. */
const MP_SESSION_MAX_AGE=12*60*60*1000;
function mpStoredSessionUsable(){
  const s=mpReadSession();
  if(!s||!s.room)return null;
  const savedAt=Number(s.savedAt)||0;
  // No timestamp at all means a session written by an older build. It is kept,
  // because refusing it would strand anyone mid-game across an update.
  if(savedAt&&Date.now()-savedAt>MP_SESSION_MAX_AGE)return null;
  return s;
}
function mpReadSession(){
  try{
    let raw=null;
    try{raw=sessionStorage.getItem(MP_SESSION_KEY);}catch(_){}
    if(!raw){try{raw=localStorage.getItem(MP_SESSION_KEY);}catch(_){}}
    if(!raw)return null;
    const d=JSON.parse(raw);
    if(!d||typeof d.room!=="string"||d.room.length!==6)return null;
    return d;
  }catch(_){return null;}
}
function mpSaveHostState(snapshot){
  if(!mp.active||!mp.host||!mp.room||!snapshot)return;
  mpLocalSavePending={room:mp.room,snapshot};
  if(!mpLocalSaveTimer)mpLocalSaveTimer=setTimeout(mpFlushLocalSave,250);
}
let mpLocalSaveTimer=null,mpLocalSavePending=null;
function mpFlushLocalSave(){
  if(mpLocalSaveTimer)clearTimeout(mpLocalSaveTimer);
  mpLocalSaveTimer=null;
  const pending=mpLocalSavePending;mpLocalSavePending=null;
  try{
    if(!pending||!mp.host||pending.room!==mp.room)return;
    const data={room:pending.room,savedAt:Date.now(),snapshot:pending.snapshot};
    const raw=JSON.stringify(data);
    try{sessionStorage.setItem(MP_HOST_STATE_KEY,raw);}catch(_){}
    try{localStorage.setItem(MP_HOST_STATE_KEY,raw);}catch(_){}
  }catch(_){}
}
function mpReadHostState(){
  try{
    let raw=null;
    try{raw=sessionStorage.getItem(MP_HOST_STATE_KEY);}catch(_){}
    if(!raw){try{raw=localStorage.getItem(MP_HOST_STATE_KEY);}catch(_){}}
    if(!raw)return null;
    const d=JSON.parse(raw);
    if(!d||!d.snapshot||d.room!==mp.room)return null;
    return d.snapshot;
  }catch(_){return null;}
}
function mpClearHostState(){clearTimeout(mpLocalSaveTimer);mpLocalSaveTimer=null;mpLocalSavePending=null;try{sessionStorage.removeItem(MP_HOST_STATE_KEY);}catch(_){}try{localStorage.removeItem(MP_HOST_STATE_KEY);}catch(_){}}
window.addEventListener("pagehide",mpFlushLocalSave);
/* ---------- Server-side room state ----------
   The project's Supabase already has a `rooms` table (code, state jsonb,
   updated_at) that nothing ever used: the whole game ran on Realtime
   broadcasts, so the room lived and died with the host's tab, and the local
   mirror was per-browser. The host now mirrors its authoritative snapshot
   there. Two things depend on that copy existing:
     - a player who reloads or reopens the room rejoins a game already in
       progress instead of landing in an empty lobby,
     - when the host disappears, whoever inherits authority can pull a
       complete snapshot from the server rather than trusting whatever the
       last broadcast happened to contain.
   Each browser receives a Supabase anonymous identity. RLS then limits reads
   to room members and writes to the room owner. The room code remains the
   invite, while the publishable API key alone grants no table access. */
const MP_SERVER_SAVE_DEBOUNCE=1200;
let mpServerSaveTimer=null;
let mpServerSaveSeq=0;
function mpServerRoomCode(){return String(mp.room||"").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6);}
function mpServerSaveNow(snapshot){
  const code=mpServerRoomCode();
  const epoch=mp.transportEpoch;
  if(!code||!snapshot||!mp.active||!mp.host)return Promise.resolve(false);
  // A lobby nobody has started, or a one-player room, is not a game worth
  // keeping. Writing those would just fill the table with dead rows.
  if(!Array.isArray(snapshot.players)||snapshot.players.length<2)return Promise.resolve(false);
  const seq=++mpServerSaveSeq;
  return mpLoadSupabase().then(client=>{
    if(!client||!mp.active||!mp.host||epoch!==mp.transportEpoch||code!==mpServerRoomCode())return false;
    return client.from("rooms").update(
      {state:{...snapshot,serverSavedAt:Date.now(),serverSeq:seq},updated_at:new Date().toISOString()}
    ).eq("code",code).select("code").then(({data,error})=>{
      if(error){console.warn("CAPITAL server state save failed",error);return false;}
      return Array.isArray(data)&&data.length>0;
    });
  }).catch(e=>{console.warn("CAPITAL server state save failed",e);return false;});
}
function mpServerScheduleSave(snapshot){
  // Snapshots fire on every state commit, so this is debounced hard: the point
  // is to survive a crash, not to mirror every 350ms tick.
  mpServerPendingSave=snapshot;
  if(mpServerSaveTimer)return;
  mpServerSaveTimer=setTimeout(()=>{mpServerSaveTimer=null;const pending=mpServerPendingSave;mpServerPendingSave=null;mpServerSaveNow(pending);},MP_SERVER_SAVE_DEBOUNCE);
}
function mpServerFlushSave(snapshot){
  if(mpServerSaveTimer){clearTimeout(mpServerSaveTimer);mpServerSaveTimer=null;}
  mpServerPendingSave=null;return mpServerSaveNow(snapshot);
}
let mpServerPendingSave=null;
function mpServerCancelSave(){if(mpServerSaveTimer){clearTimeout(mpServerSaveTimer);mpServerSaveTimer=null;}mpServerPendingSave=null;}
function mpServerLoadState(){
  const code=mpServerRoomCode();
  const epoch=mp.transportEpoch;
  if(!code)return Promise.resolve(null);
  return mpLoadSupabase().then(client=>{
    if(!client||epoch!==mp.transportEpoch||code!==mpServerRoomCode())return null;
    return client.from("rooms").select("state").eq("code",code).limit(1)
      .then(({data,error})=>{
        if(error){console.warn("CAPITAL server state load failed",error);return null;}
        const row=data&&Array.isArray(data)?data[0]:null;
        return row&&row.state?row.state:null;
      });
  }).catch(e=>{console.warn("CAPITAL server state load failed",e);return null;});
}
function mpServerClearState(){
  const code=mpServerRoomCode();
  if(!code)return Promise.resolve(false);
  return mpLoadSupabase().then(client=>{
    if(!client)return false;
    return client.from("rooms").delete().eq("code",code).then(({error})=>!error);
  }).catch(()=>false);
}
async function mpEnsureRoomMembership(host,restoreSession){
  const code=mpServerRoomCode();
  if(!code)throw new Error("Invalid room code");
  const client=await mpLoadSupabase();
  // Deploy the client before the policy migration without interrupting play:
  // the old schema has no owner_id/membership table, so it keeps using public
  // rooms until the secure schema is installed. Once installed, private room
  // membership is required.
  const {error:roomSchemaError}=await client.from("rooms").select("owner_id").limit(0);
  if(roomSchemaError&&(/42703|PGRST204|column .*owner_id.*does not exist/i.test(String(roomSchemaError.code||"")+" "+String(roomSchemaError.message||""))))return "legacy";
  if(roomSchemaError)throw roomSchemaError;
  const {error:membersSchemaError}=await client.from("room_members").select("user_id").limit(0);
  if(membersSchemaError&&(/42P01|PGRST205|could not find the table|relation .* does not exist/i.test(String(membersSchemaError.code||"")+" "+String(membersSchemaError.message||""))))return "legacy";
  if(membersSchemaError)throw membersSchemaError;
  const {data:authData,error:authError}=await client.auth.getUser();
  if(authError||!authData?.user)throw authError||new Error("Anonymous sign-in is required");
  const userId=authData.user.id;
  const addMembership=async()=>{
    const {error}=await client.from("room_members").insert({room_code:code,user_id:userId});
    if(error&&error.code!=="23505")throw error;
  };
  if(host&&!restoreSession){
    const {data:existing,error:lookupError}=await client.from("rooms").select("owner_id").eq("code",code).limit(1);
    if(lookupError)throw lookupError;
    if(existing?.length&&existing[0].owner_id!==userId)throw new Error("That room code is already in use. Please create another room.");
    if(!existing?.length){
      const {error}=await client.from("rooms").insert({code,state:{},owner_id:userId});
      if(error)throw error;
    }
    await addMembership();
    return true;
  }
  if(host&&restoreSession){
    // Old sessions may predate server persistence. Create their room only if
    // it has not already been claimed; otherwise rejoin as a regular member.
    const {data,error}=await client.from("rooms").select("owner_id").eq("code",code).limit(1);
    if(error)throw error;
    if(!data?.length){
      const created=await client.from("rooms").insert({code,state:{},owner_id:userId});
      if(created.error&&created.error.code!=="23505")throw created.error;
    }
    await addMembership();
    const {data:room,error:ownerError}=await client.from("rooms").select("owner_id").eq("code",code).limit(1);
    if(ownerError)throw ownerError;
    if(!room?.length)throw new Error("Room not found");
    if(room[0].owner_id!==userId){mp.host=false;return false;}
    return true;
  }
  await addMembership();
  return true;
}
/* A stored state is only usable if it is a real game for this room. Anything
   else means a stale or hand-written row, and loading that into a live board
   would be worse than starting from nothing. */
function mpServerStateUsable(s){
  if(!s||typeof s!=="object")return false;
  if(!Array.isArray(s.players)||s.players.length<2||s.players.length>8)return false;
  if(!s.players.every((p,i)=>p&&p.id===i&&Number.isFinite(p.money)&&Number.isInteger(p.pos)&&p.pos>=0&&p.pos<40))return false;
  if(!Number.isInteger(s.turn)||!s.players[s.turn]||!Object.values(STATES).includes(s.state))return false;
  if(!Array.isArray(s.tiles)||s.tiles.length!==TILES.length)return false;
  if(!s.tiles.every((t,i)=>t&&t.id===i&&(t.owner==null||Number.isInteger(t.owner)&&!!s.players[t.owner])))return false;
  // mpSnapshot stamps the room it was taken from. A row for a different room
  // means the code collided or the row was edited by hand.
  if(s.room!=null&&String(s.room).toUpperCase()!==mpServerRoomCode())return false;
  return true;
}
/* Adopt a stored game when this client has nothing better.
   A live host answers a JOIN with a full snapshot within a few hundred
   milliseconds, so the guard below is what keeps this from overwriting a
   running game with a slightly older stored copy: the stored state is only
   applied while we still hold no game at all. */
function mpHasLiveGame(){return players.length>1||mp.lastAppliedSeq>0;}
function mpTryServerRestore(reason=""){
  if(!mp.active)return Promise.resolve(false);
  if(mpHasLiveGame())return Promise.resolve(false);
  const room=mp.room,epoch=mp.transportEpoch;
  return mpServerLoadState().then(s=>{
    if(!mp.active||mp.room!==room||mp.transportEpoch!==epoch)return false;
    // A snapshot may have arrived while we were reading. Never race it.
    if(mpHasLiveGame())return false;
    if(!mpServerStateUsable(s))return false;
    if(!mp.host&&s.hostClientId)mp.hostId=String(s.hostClientId);
    mp.authorityTerm=Number(s.authorityTerm)||0;
    mpApplySnapshot(s);
    // A restored game may have been restored precisely because the host was
    // gone. Start the stall watch from now: if the real host is alive its
    // heartbeats keep resetting the clock, and if it is not, the same election
    // that rescues a mid-game disconnect rescues this one.
    if(!mp.host){mp.lastTickAt=Date.now();mpStartHostWatch();}
    log(`Restored the saved game for room ${mp.room}.`);
    toast("Game restored from the server.","good");
    if(reason)console.info("CAPITAL server restore",reason);
    return true;
  });
}
/* ---------- Host migration ----------
   The host was the only game authority and there was no way to give that up:
   close its tab and a thirty minute game is over for everyone, with the state
   living in nothing but that browser. Now authority is recoverable.

   The hard part is not handing over, it is making sure exactly one client
   takes over. Two hosts would each publish their own snapshots and the game
   would fork silently, which is far worse than the bug being fixed. So the
   successor is not negotiated, it is *derived*: every client computes the same
   answer from the same data, so there is nothing to disagree about. The rule
   is the lowest clientId among the members currently in the room. clientId is
   an opaque random string, so this has nothing to do with join order or clock
   skew, and every participant lands on the same winner independently.

   Being elected is not enough, so the claim is re-checked after announcing
   and stepped down if the answer changed while presence was still settling.
   And a claim is only obeyed from the client that actually won, which stops a
   client that lost the election from talking its way into authority.

   The host's heartbeat (a stateTick every 350ms) is what everyone watches. Six
   seconds of silence during a running game means the host is gone. */
const MP_HOST_STALL_MS=6000;
const MP_HOST_CLAIM_DELAY=1500;
function mpPresentClientIds(){
  // Everyone visible in presence, plus our own claim, plus the member list we
  // were told about. Presence alone can lag right after a join, so all three
  // are merged and the union is what the election runs on.
  const ids=new Set([mp.clientId]);
  try{
    const pres=(mp.channel&&mp.channel.presenceState)?(mp.channel.presenceState()||{}):{};
    Object.keys(pres).forEach(k=>{
      const arr=Array.isArray(pres[k])?pres[k]:[];
      arr.forEach(m=>{if(m&&m.clientId)ids.add(String(m.clientId));});
    });
  }catch(_){}
  try{(mp.members||[]).forEach(m=>{if(m&&m.clientId)ids.add(String(m.clientId));});}catch(_){}
  return [...ids];
}
function mpElectedHostId(previousHostId=mp.hostId){
  // The host we were hearing from is, by construction, the one that went
  // silent. Leaving it in the running would hand the election straight back to
  // a dead client, and the successor would never be elected at all - which is
  // exactly what happened when this only excluded clients presence had already
  // pruned, since presence leave is slow and is not acted on by guests.
  const gone=previousHostId?String(previousHostId):null;
  const ids=mpPresentClientIds().filter(id=>!gone||id!==gone);
  if(!ids.length)return mp.clientId;
  // Plain string sort: stable, and identical on every client because it is
  // the same set of the same opaque ids.
  return mpSecElectionOrder(ids)[0];
}
function mpIsElectedHost(){return mpElectedHostId()===mp.clientId;}
function mpStopHostWatch(){
  if(mp.hostWatchTimer){clearInterval(mp.hostWatchTimer);mp.hostWatchTimer=null;}
  if(mp.claimTimer){clearTimeout(mp.claimTimer);mp.claimTimer=null;}
}
/* Only meaningful for a guest in a running game. A room still in its lobby
   has no host to replace, and a guest with no game yet has nothing to watch
   for - the restore path handles that case instead. */
function mpStartHostWatch(){
  if(mp.hostWatchTimer)return;
  mp.hostWatchTimer=setInterval(()=>{
    if(!mp.active||!mp.connected||mp.host||!mpGameRunning())return;
    if(!mp.lastTickAt)return;
    if(Date.now()-mp.lastTickAt<MP_HOST_STALL_MS)return;
    if(mp.claimTimer)return;
    // Let presence settle before electing. Two clients that notice the stall
    // at slightly different moments must not compute different member sets.
    mp.claimTimer=setTimeout(()=>{
      mp.claimTimer=null;
      if(!mp.active||mp.host)return;
      if(Date.now()-mp.lastTickAt<MP_HOST_STALL_MS)return;
      if(!mpIsElectedHost())return;
      mpBecomeHost();
    },MP_HOST_CLAIM_DELAY);
  },1000);
}
function mpStepDownHost(successorId){
  if(!mp.host)return;
  mp.host=false;
  if(successorId)mp.hostId=String(successorId);
  runId++;cancelFrames();cancelBotTimers();clearMovingPiece();
  if(activeAuction){auctionCancelTimers(activeAuction);activeAuction=null;}
  mp.lastAppliedSeq=0;mp.lastRealtimeStateSeq=0;mp.lastPacketSeq=0;
  mp.authoritySettled=false;mp.awaitingSnapshot=true;
  mpStopRealtimeHeartbeat();
  // A former host must stop writing, or it would keep overwriting the new
  // host's snapshots in the server copy.
  mpServerCancelSave();
  mpPersistSession();
  toast("Another player is now hosting this game.","info");
  mp.lastTickAt=Date.now();mpStartHostWatch();mpRequestSync();
  // Pull the authoritative state from the new host rather than trusting what
  // this client last happened to receive.
  setTimeout(()=>{if(mp.active&&!mp.host&&mp.connected)mpSend({kind:"join",member:mpLocalPresence(),wantSnapshot:true});},400);
}
function mpBecomeHost(){
  if(!mp.active||!mp.connected||mp.host)return Promise.resolve(false);
  const previousHostId=mp.hostId,epoch=mp.transportEpoch;
  if(mpElectedHostId(previousHostId)!==mp.clientId)return Promise.resolve(false);
  const saved=mp.latestSnapshot;
  if(!saved){mpRequestSync();return Promise.resolve(false);}
  mp.host=true;
  mp.hostId=mp.clientId;
  mp.authorityTerm++;
  mp.authoritySettled=true;
  mpStopRealtimeHeartbeat();
  mpStopHostWatch();
  if(mp.claimTimer){clearTimeout(mp.claimTimer);mp.claimTimer=null;}
  // Adopt this client's own state if it already has the game; otherwise take
  // the server copy, which is the last thing the previous host committed. The
  // guard is re-checked after the read so a snapshot arriving mid-read wins.
  return Promise.resolve().then(()=>{
    if(!mp.active||mp.transportEpoch!==epoch)return false;
    // Presence may have changed while we were reading. If we are no longer the
    // right host, stand down rather than fork the game.
    if(mpElectedHostId(previousHostId)!==mp.clientId){mpStepDownHost(previousHostId);return false;}
    mp.snapshotSeq=Math.max(mp.snapshotSeq,mp.lastAppliedSeq);
    mp.realtimeStateSeq=Math.max(mp.realtimeStateSeq,mp.lastRealtimeStateSeq);
    mp.channel?.track(mpLocalPresence()).catch(()=>{});
    mpSend({kind:"hostClaim",clientId:mp.clientId,previousHostId,term:mp.authorityTerm});
    mpRestoreAuthority(saved);
    mpStartRealtimeHeartbeat();
    mpPersistSession();
    if(mpGameRunning()){
      mpPublishSnapshot(true);
      log("The previous host disconnected. You have taken over as host.");
      toast("The host disconnected — you have taken over.","good");
      showActionEvent("hostchange",mpLocalPlayer()||{id:turn,name:mp.localName,color:PLAYER_COLORS[0]||"#f4c95d",mpClientId:mp.clientId,bankrupt:false,money:0,pos:0},
        {titleEn:"HOST RECOVERED",detailEn:"The game carried on without losing state.",icon:"👑",tone:"gold",duration:2800});
    }else{
      mpShowLobby();
    }
    return true;
  }).catch(e=>{
    console.warn("CAPITAL host takeover failed",e);
    mp.host=false;
    return false;
  });
}
/* A returning original host is the dangerous case: it reconnects believing it
   still owns the room and would immediately publish over the successor's game.
   The server copy records who the authority was, and that record is the
   tiebreak - not a fresh election, which would hand the room to whichever
   clientId happens to sort first. */
function mpServerClaimsAnotherHost(s){
  if(!s||typeof s!=="object")return false;
  const prev=s.hostClientId!=null?String(s.hostClientId):null;
  return !!(prev&&prev!==mp.clientId);
}
// Restore data and the pending decision, never a dead animation callback.
// Paying/rolling is resumed exactly once by the new authority.
function mpRestoreAuthority(s){
  if(!mpServerStateUsable(s))return false;
  cancelFrames();cancelBotTimers();clearMovingPiece();dropRemoteMovement();runId++;
  pendingRoll=null;
  if(activeAuction){auctionCancelTimers(activeAuction);activeAuction=null;}
  mpStopAuctionClock();mpPendingDebt=null;mpPendingCard=null;
  clearModal();mp.lastModalSig="";mp.lastAppliedSeq=0;
  mpApplySnapshot(s);
  mp.snapshotSeq=Math.max(mp.snapshotSeq,Number(s.seq)||0);
  mp.matchId=s.matchId||mp.matchId||Date.now().toString(36);
  mp.packetSeq=Math.max(mp.packetSeq,Number(s.packetSeq)||0);
  mp.latestSnapshot=JSON.parse(JSON.stringify(s));
  clearModal();
  const p=currentPlayer();
  if(!p||state===STATES.GAME_OVER){showGameOver(alive()[0]||p);return true;}
  if(p.bankrupt||p.left){nextTurn();return true;}
  if(s.auction){
    const a=s.auction,t=TILES[Number(a.tileId)];
    if(t){
      activeAuction={tile:t,turnPlayer:players[a.turnPlayerId]||p,currentBid:Number(a.currentBid)||0,
        highestBidder:a.highestBidder,clockSeq:Number(a.clockSeq)||0,closed:false,
        endsAt:performance.now()+Math.max(0,Number(a.remainingMs)||0),lastBidAt:performance.now(),
        history:a.history||[],bots:[],botTimers:new Set(),rafIds:new Set()};
      state=STATES.TILE_ACTION;renderAuction(activeAuction);auctionStartTimer(activeAuction);
    }
  }else if(s.pendingDebt||s.modalData?.kind==="debt"){
    const d=s.pendingDebt||s.modalData,debtor=players[d.playerId];
    if(debtor)requirePayment(debtor,d.amount,d.creditorId,d.reason,
      settled=>mpResumePayment(d,settled),d.continuation);
  }else if(s.modalKind==="card"&&s.modalData){
    const d=s.modalData,table=d.deck==="chance"?CHANCE_CARDS:CHEST_CARDS;
    const raw=table[d.index];
    if(raw){
      mpPendingCard={playerId:p.id,card:{...raw,deck:d.deck,index:d.index}};
      authoritativeModalData=d;modalKind="card";
      if(mpIsLocalPlayer(p)){
        modalRoot.innerHTML=mpRenderModal(d);modalOpen=true;
        modalRoot.querySelector("#cardOk").onclick=()=>{const card=mpPendingCard.card;clearModal();applyCard(p,card);};
      }
    }
  }else if(s.modalKind==="buy"){
    state=STATES.TILE_ACTION;showBuyModal(p,TILES[s.modalData?.tileId??p.pos]);
  }else if(s.modalKind==="jail"){
    state=STATES.WAITING_FOR_ROLL;showJailModal(p);
  }else if(state===STATES.MOVING&&s.movement){
    const m=s.movement;
    p.pos=Number(m.fromPos)||0;
    animateMove(p,Number(m.steps)||0,()=>landPlayer(p));
  }else if(state===STATES.ROLLING){
    const r=s.pendingRoll;
    beginTurnRoll(p,!!r?.jailRoll,r?.d1??lastDice[0],r?.d2??lastDice[1]);
  }else if(state===STATES.TILE_ACTION){
    onTileLand(p);
  }else if(state===STATES.TURN_END){
    updateBadge();
  }else{
    state=STATES.WAITING_FOR_ROLL;
    if(!p.human)scheduleBotAction(p,()=>beginBotTurn(p),350);
  }
  renderTokens();renderPlayers();updateBadge();return true;
}
function mpResumePayment(d,settled){
  const p=players[d.playerId],c=d.continuation;
  if(c?.kind==="auction"){
    const t=TILES[c.tileId];
    if(settled&&t){t.owner=p.id;showPropertyAcquiredFx(p,t);}
    renderTokens();renderPlayers();completeTileAction(players[c.turnPlayerId]);
  }else{
    if(settled&&d.creditorId!=null)showRentIncome(players[d.creditorId],p,d.amount,TILES[p.pos]);
    renderPlayers();completeTileAction(p);
  }
}
