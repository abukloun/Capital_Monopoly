"use strict";
/* ---------- Supabase Realtime transport. The host is the only game authority. ---------- */
// Multiplayer is intentionally server-assisted now: GitHub Pages serves the UI,
// while Supabase Realtime carries small actions/events and authoritative state.
const SUPABASE_URL = "https://dnrmuzdguwfebchykwrv.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_xl9iTLk9QMYv96_Rjjhn6Q_ObD6Lnlh";
const SUPABASE_CHANNEL_PREFIX = "capital-v21-room-";
let mpSupabaseClient = null;
let mpSupabaseLoading = null;
let mpSupabaseAuthTask = null;
let mpSecureRoomAuth = false;
let mpReconnectTimer = null;
let mpPresenceTimer = null;

function mpLoadSupabase(){
  if(window.supabase?.createClient){
    mpSupabaseClient=mpSupabaseClient||window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{realtime:{params:{eventsPerSecond:40}},auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
    return Promise.resolve(mpSupabaseClient);
  }
  if(mpSupabaseLoading)return mpSupabaseLoading;
  mpSupabaseLoading=new Promise((resolve,reject)=>{
    const urls=[
      "vendor/supabase.js",
      "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.min.js",
      "https://unpkg.com/@supabase/supabase-js@2.118.0/dist/umd/supabase.min.js"
    ];
    let i=0;
    const next=()=>{
      if(window.supabase?.createClient){
        try{mpSupabaseClient=window.supabase.createClient(SUPABASE_URL,SUPABASE_ANON_KEY,{realtime:{params:{eventsPerSecond:40}},auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});resolve(mpSupabaseClient);}catch(e){reject(e);}return;
      }
      if(i>=urls.length){reject(new Error("Supabase SDK could not load"));return;}
      const sc=document.createElement("script");sc.src=urls[i++];sc.async=true;
      let done=false;
      const finish=ok=>{if(done)return;done=true;clearTimeout(timer);sc.onload=null;sc.onerror=null;ok?next():next();};
      const timer=setTimeout(()=>finish(false),10000);
      sc.onload=()=>finish(true);sc.onerror=()=>finish(false);document.head.appendChild(sc);
    };
    next();
  }).finally(()=>{mpSupabaseLoading=null;});
  return mpSupabaseLoading;
}

function mpIsTransientSupabaseError(error){
  const code=String(error?.code||"").toUpperCase();
  const status=Number(error?.status||error?.statusCode||error?.context?.status||0);
  const message=String(error?.message||error||"");
  return [408,425,429,500,502,503,504].includes(status)
    ||["PGRST000","57014","08000","08003","08006","ECONNRESET","ECONNREFUSED","ETIMEDOUT"].includes(code)
    ||/failed to fetch|network error|connection refused|temporarily unavailable|gateway timeout|service unavailable|supabase-subscribe-timeout/i.test(message);
}
async function mpRetryTransientSupabase(operation,attempts=3){
  let lastError=null;
  for(let attempt=0;attempt<attempts;attempt++){
    try{return await operation();}
    catch(error){
      lastError=error;
      if(attempt===attempts-1||!mpIsTransientSupabaseError(error))throw error;
      await new Promise(resolve=>setTimeout(resolve,500*Math.pow(2,attempt)));
    }
  }
  throw lastError||new Error("Supabase request failed");
}

function mpEnsureSupabaseAuth(){
  if(mpSupabaseAuthTask)return mpSupabaseAuthTask;
  mpSupabaseAuthTask=mpLoadSupabase().then(async client=>{
    const {data}=await mpRetryTransientSupabase(async()=>{
      const result=await client.auth.getSession();
      if(result.error)throw result.error;
      return result;
    });
    if(data?.session?.user)return data.session.user;
    const signed=await mpRetryTransientSupabase(async()=>{
      const result=await client.auth.signInAnonymously();
      if(result.error)throw result.error;
      return result;
    });
    if(!signed.data?.user)throw new Error("Supabase did not return an anonymous user");
    return signed.data.user;
  }).finally(()=>{mpSupabaseAuthTask=null;});
  return mpSupabaseAuthTask;
}

function mpChannelName(){return SUPABASE_CHANNEL_PREFIX+String(mp.room||"").toUpperCase();}
function mpLocalPresence(){return {clientId:mp.clientId,name:mp.localName||"Player",host:!!mp.host,joinedAt:mp.joinedAt||Date.now()};}
function mpRequestSync(){
  if(!mp.active||mp.host||!mp.connected)return;
  if(mp.resyncTimer)return;
  const epoch=mp.transportEpoch;
  mpSend({kind:"syncRequest"});
  mp.resyncTimer=setTimeout(()=>{
    mp.resyncTimer=null;
    if(epoch!==mp.transportEpoch||!mp.active||mp.host||!mp.connected)return;
    mpSend({kind:"join",member:mpLocalPresence(),wantSnapshot:true});
    if(!mpHasLiveGame())mpTryServerRestore("resync");
    if(mp.awaitingSnapshot)mpRequestSync();
  },2000);
}
function mpSend(payload){
  if(!mp.active||!mp.connected||!mp.channel)return false;
  try{
    const channel=mp.channel;
    const message={...payload,_capitalTs:Date.now(),_capitalSender:mp.clientId,
      _capitalRoom:mp.room,_capitalMatch:mp.matchId,_capitalTerm:mp.authorityTerm,_capitalSeq:++mp.packetSeq,_capitalSession:mp.transportSession};
    const onResult=(result,e)=>{
      if(e){console.warn("CAPITAL send failed",e);if(!mp.host)mpRequestSync();return;}
      if(result!=="ok"&&mp.channel===channel){console.warn("CAPITAL send not acknowledged",result);if(!mp.host)mpRequestSync();}
    };
    if(mpSecActive())mpSecSend(channel,message,onResult);
    else Promise.resolve(channel.send({type:"broadcast",event:"capital",payload:message})).then(r=>onResult(r,null)).catch(e=>onResult(null,e));
    if(payload.kind==="action"){
      mp.awaitingSnapshot=true;
      mpRequestSync();
    }
    return true;
  }catch(e){console.warn("CAPITAL Supabase send failed",e);return false;}
}
function mpRealtimeSend(payload){return mpSend(payload);}
let mpEventSeq=0;
let mpLastCommitAt=0;
let mpCommitQueued=false;
let mpCommitForce=false;
function mpRealtimeEvent(type,payload={}){
  if(!mp.active||!mp.host||!mp.connected)return;
  const syncState=type!=="LOG";
  const stateSeq=syncState?(mp.snapshotSeq+1):null;
  mpRealtimeSend({kind:"realtimeEvent",event:{seq:++mpEventSeq,stateSeq,type,at:Date.now(),...payload}});
}
function mpBuildRealtimeState(){
  return {
    seq:++mp.realtimeStateSeq,
    snapshotSeq:mp.snapshotSeq,
    pendingRoll:pendingRoll?{...pendingRoll}:null,
    turn,state,extraTurnPending:!!extraTurnPending,
    lastRollTotal:Number(lastRollTotal)||0,
    lastDice:Array.isArray(lastDice)?lastDice.slice(0,2):[1,1],
    players:players.map(p=>({id:p.id,mpClientId:p.mpClientId||null,pos:Number(p.pos)||0,money:Number(p.money)||0,bankrupt:!!p.bankrupt,left:!!p.left,inJail:!!p.inJail,jailAttempts:Number(p.jailAttempts)||0,getOutCards:Number(p.getOutCards)||0,doubles:Number(p.doubles)||0})),
    movement:mpAuthoritativeMovement?{...mpAuthoritativeMovement}:null,
    auction:activeAuction&&!activeAuction.closed?{tileId:activeAuction.tile?.id,turnPlayerId:activeAuction.turnPlayer?.id??null,currentBid:Number(activeAuction.currentBid)||0,highestBidder:activeAuction.highestBidder==null?null:Number(activeAuction.highestBidder),clockSeq:Number(activeAuction.clockSeq)||0,remainingMs:Math.max(0,(activeAuction.endsAt||performance.now())-performance.now()),history:Array.isArray(activeAuction.history)?activeAuction.history.slice(-12):[]}:null
  };
}
function mpStartRealtimeHeartbeat(){
  if(mp.syncTimer)clearInterval(mp.syncTimer);
  mp.syncTimer=setInterval(()=>{if(mp.active&&mp.host&&mp.connected)mpRealtimeSend({kind:"stateTick",state:mpBuildRealtimeState()});},350);
}
function mpStopRealtimeHeartbeat(){if(mp.syncTimer){clearInterval(mp.syncTimer);mp.syncTimer=null;}}
function mpCommitState(reason="state",force=false){
  if(!mp.active||!mp.host||!mp.connected)return false;
  if(state===STATES.MOVING&&!force)return false;
  mpCommitForce=mpCommitForce||!!force;
  if(mpCommitQueued)return true;
  mpCommitQueued=true;
  Promise.resolve().then(()=>{
    mpCommitQueued=false;const doForce=mpCommitForce;mpCommitForce=false;
    if(!mp.active||!mp.host||!mp.connected)return;
    if(state===STATES.MOVING&&!doForce)return;
    mpLastCommitAt=Date.now();mpPublishSnapshot(true);
  });
  return true;
}
function mpGameRunning(){return players.length>0&&gameWrap?.style.display==="block";}
function mpMembersSorted(){return [...mp.members].sort((a,b)=>(a.joinedAt||0)-(b.joinedAt||0)||String(a.clientId).localeCompare(String(b.clientId))).slice(0,8);}
function mpRefreshMembersFromPresence(announce=true){
  if(!mp.channel)return;
  try{
    const presence=mp.channel.presenceState()||{};
    const list=[];
    Object.keys(presence).forEach(key=>{
      const meta=Array.isArray(presence[key])?presence[key][presence[key].length-1]:null;
      if(meta?.clientId&&!list.some(x=>x.clientId===meta.clientId))list.push({...meta});
    });
    if(!list.some(x=>x.clientId===mp.clientId))list.push(mpLocalPresence());
    const before=JSON.stringify(mp.members.map(x=>x.clientId).sort());
    mp.members=mpMembersSortedFrom(list);
    if(!mp.hostId){const host=mp.members.find(m=>m.host&&mpSecMayBeHost(m.clientId));if(host)mp.hostId=String(host.clientId);}
    const after=JSON.stringify(mp.members.map(x=>x.clientId).sort());
    if(mp.host&&announce&&before!==after){mpSend({kind:"lobby",members:mp.members});if(modalKind==="mpLobby")mpShowLobby();mpServerDropIfEmpty();}
  }catch(e){console.warn("CAPITAL presence sync failed",e);}
}
function mpShowLobby(options={}){
  const preview=!!options.preview;
  const members=preview?[
    {clientId:mp.clientId||"preview-host",name:"Player",host:true,joinedAt:1},
    {clientId:"preview-guest",name:"Friend",host:false,joinedAt:2}
  ]:mpMembersSorted();
  const room=preview?"DEMO42":mp.room;
  const lobbyDieFace=(value,side)=>{
    const spots={1:["2/2"],2:["1/1","3/3"],3:["1/1","2/2","3/3"],4:["1/1","1/3","3/1","3/3"],5:["1/1","1/3","2/2","3/1","3/3"],6:["1/1","2/1","3/1","1/3","2/3","3/3"]}[value]||["2/2"];
    return `<i class="face-${side}" aria-hidden="true">${spots.map(pos=>`<b style="grid-area:${pos}"></b>`).join("")}</i>`;
  };
  const lobbyDie=(top,front,right)=>`<span class="capital-lobby-die">${lobbyDieFace(front,"front")}${lobbyDieFace(right,"right")}${lobbyDieFace(top,"top")}</span>`;
  const ownCount=members.length;
  const connecting=!!options.connecting;
  const ready=!preview&&!connecting&&mp.connected&&mp.host&&ownCount>=2;
  const status=preview?"Offline preview · sample players and room code. No room is created and no data is sent.":connecting?"Connecting securely to the room… This may take a few seconds.":ownCount<2?"Invite at least one friend to start the game.":mp.host?"You can start now or invite a few more friends first.":"The host will start the game when the table is ready.";
  const roster=members.map((m,i)=>`<div class="capital-room-player" style="--seat-color:${PLAYER_COLORS[i]||PLAYER_COLORS[0]}"><span class="capital-room-avatar" aria-hidden="true">${escapeHtml(String(m.name||"Player").trim().charAt(0).toUpperCase()||"P")}</span><span class="capital-room-player-copy"><strong>${escapeHtml(m.name||"Player")}</strong><small>${m.host?`<span class="capital-room-host">Host</span>`:"Player"}${m.clientId===mp.clientId?` · <span class="capital-room-you">You</span>`:""}</small></span><span class="capital-room-seat">${String(i+1).padStart(2,"0")}</span></div>`).join("");
  const emptySeats=Array.from({length:Math.max(0,8-ownCount)},(_,i)=>`<div class="capital-room-empty"><span aria-hidden="true">＋</span><span>Open seat ${ownCount+i+1}</span></div>`).join("");
  modalRoot.innerHTML=`<div class="modal-bg capital-mp-bg capital-room-bg"><section class="modal capital-mp-modal capital-room-lobby${connecting?" is-connecting":""}" role="dialog" aria-modal="true" aria-labelledby="capitalRoomTitle">
    <main class="capital-room-main">
      <div><div class="capital-room-brand"><span class="capital-room-brand-mark" aria-hidden="true">♟</span><span>CAPITAL<small>BUY · BUILD · TRADE · WIN</small></span></div>
        <header class="capital-room-intro"><span class="capital-room-kicker">${preview?"Lobby preview":connecting?"Connecting":"Multiplayer room"}</span><h2 id="capitalRoomTitle">${connecting?"Opening your game…":"Gather around the table."}</h2><p>${connecting?"Your room is being prepared. You can stay here while the connection starts.":"Bring your friends in, check the rules, and start building an empire together."}</p></header>
        <div class="capital-lobby-board" aria-hidden="true">
          <div class="capital-lobby-tile corner"><span>START</span><small>+ $200</small></div><div class="capital-lobby-tile gold"><span>Merchant</span><small>$220</small></div><div class="capital-lobby-tile pink"><span>CHANCE</span><small>Draw</small></div><div class="capital-lobby-tile gold"><span>Bank Ave.</span><small>$220</small></div><div class="capital-lobby-tile corner"><span>VACATION</span></div>
          <div class="capital-lobby-tile blue"><span>Airport</span><small>$200</small></div><div class="capital-lobby-tile green"><span>Water Co.</span><small>$150</small></div><div class="capital-lobby-tile pink"><span>Surprise</span><small>Draw</small></div>
          <div class="capital-lobby-tile corner"><span>VACATION</span></div><div class="capital-lobby-tile pink"><span>Surprise</span><small>Draw</small></div><div class="capital-lobby-tile blue"><span>Airport</span><small>$200</small></div><div class="capital-lobby-tile green"><span>Chest</span><small>Collect</small></div><div class="capital-lobby-tile corner"><span>JAIL</span></div>
          <div class="capital-lobby-tile blue"><span>Airport</span><small>$200</small></div><div class="capital-lobby-tile gold"><span>Salt</span><small>$200</small></div><div class="capital-lobby-tile pink"><span>CHANCE</span><small>Draw</small></div>
          <div class="capital-lobby-center"><small>THE GAME IS BETTER TOGETHER</small><div class="capital-lobby-dice">${lobbyDie(5,1,2)}${lobbyDie(4,1,5)}</div><strong>CAPITAL</strong></div>
        </div>
      </div>
      <div class="capital-room-code-wrap"><div><span class="capital-room-code-label">${preview?"Sample room code":"Room code · share to invite"}</span><strong class="capital-room-code">${escapeHtml(room)}</strong></div><div class="capital-room-invite-actions"><button class="btn no capital-room-copy" id="mpCopyCode" type="button" ${preview?"disabled":""}>Copy code</button><button class="btn no capital-room-copy" id="mpCopyInvite" type="button" ${preview?"disabled":""}>Copy invite link</button></div></div>
    </main>
    <aside class="capital-room-sidebar"><div class="capital-room-roster-head"><h3>Players</h3><span class="capital-room-count"><b>${ownCount}</b> / 8 seats</span></div>
      <div class="capital-room-roster" aria-label="Players in this room">${roster}${emptySeats}</div>
      <div class="capital-room-status" role="status">${status}</div>
      <div class="capital-room-rules"><span class="capital-room-rules-label">Game rules</span><strong>${escapeHtml(gameSettingsSummary(gameSettings))}</strong></div>
      <div class="capital-room-actions"><button class="btn no" id="mpSettings" type="button" ${preview?"disabled":""}>⚙ Rules</button><button class="btn no" id="mpLeave" type="button">${preview?"Back":"Leave"}</button><button class="btn yes" id="mpStart" type="button" ${ready?"":"disabled"}>${preview?"Preview only":mp.host?"Start game":"Waiting for host"}<span aria-hidden="true">　→</span></button></div>
    </aside>
  </section></div>`;
  modalOpen=true;modalKind=preview?"mpLobbyPreview":"mpLobby";
  const copyCode=()=>mpCopyRoomCode();
  if(!preview){
    modalRoot.querySelector("#mpCopyCode")?.addEventListener("click",copyCode);
    modalRoot.querySelector("#mpCopyInvite")?.addEventListener("click",()=>mpCopyText(mpInviteLink()).then(ok=>toast(ok?"Invite link copied.":"Copy failed.",ok?"ok":"warn")));
    modalRoot.querySelector("#mpStart")?.addEventListener("click",mpStartGame);
    modalRoot.querySelector("#mpLeave")?.addEventListener("click",mpLeaveRoom);
    modalRoot.querySelector("#mpSettings")?.addEventListener("click",()=>openGameSettings(mp.host));
  }else{
    modalRoot.querySelector("#mpLeave")?.addEventListener("click",()=>{
      clearModal();modalOpen=false;modalKind=null;
      if(typeof options.onPreviewClose==="function")options.onPreviewClose();
    });
  }
}
