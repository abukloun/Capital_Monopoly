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
function mpLocalPresence(){return {clientId:mp.clientId,name:mp.localName||"Player",host:!!mp.host,joinedAt:mp.joinedAt||Date.now(),color:profileColor()};}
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
    // A colour or name change is a lobby change too, not only who is here.
    const sig=ms=>JSON.stringify(ms.map(x=>[x.clientId,x.name,x.color]).sort());
    const before=sig(mp.members);
    mp.members=mpMembersSortedFrom(list);
    if(!mp.hostId){const host=mp.members.find(m=>m.host&&mpSecMayBeHost(m.clientId));if(host)mp.hostId=String(host.clientId);}
    const after=sig(mp.members);
    if(mp.host&&announce&&before!==after){mpSend({kind:"lobby",members:mp.members});if(modalKind==="mpLobby")mpShowLobby();mpServerDropIfEmpty();}
  }catch(e){console.warn("CAPITAL presence sync failed",e);}
}
/* Choosing a token colour in the lobby: remembered, published through
   presence (the host re-announces the lobby on the change), drawn at once. */
function mpPickColor(color){
  if(!PLAYER_COLORS.includes(color)||mpGameRunning())return;
  profileSet({color:color});
  const me=mp.members.find(m=>m.clientId===mp.clientId);if(me)me.color=color;
  mp.channel?.track(mpLocalPresence()).catch(()=>{});
  if(mp.host)mpSend({kind:"lobby",members:mp.members});
  if(modalKind==="mpLobby")mpShowLobby();
}
function mpShowLobby(options={}){
  // The lobby is redrawn on every change, which replaces the token a picker hangs from.
  if(typeof capCloseColorPicker==="function")capCloseColorPicker();
  const preview=!!options.preview;
  const members=preview?[
    {clientId:mp.clientId||"preview-host",name:"Player",host:true,joinedAt:1},
    {clientId:"preview-guest",name:"Friend",host:false,joinedAt:2}
  ]:mpMembersSorted();
  const room=preview?"DEMO42":mp.room;
  const ownCount=members.length;
  const connecting=!!options.connecting;
  const ready=!preview&&!connecting&&mp.connected&&mp.host&&ownCount>=2;
  const status=preview?"Offline preview · sample players and room code. No room is created and no data is sent.":connecting?"Connecting securely to the room… This may take a few seconds.":ownCount<2?"Invite at least one friend to start the game.":mp.host?"You can start now or invite a few more friends first.":"The host will start the game when the table is ready.";
  const seatColors=assignPlayerColors(members.map(m=>m&&m.color));
  const myIndex=members.findIndex(m=>m.clientId===mp.clientId);
  const takenByOthers=new Set(seatColors.filter((_,i)=>i!==myIndex));
  const myColor=myIndex>=0?seatColors[myIndex]:profileColor();
  const token=(m,i)=>m.clientId===mp.clientId&&!preview
    ?`<button type="button" class="cap-token-btn lb-token-btn" id="mpMyToken" aria-label="Change token colour" aria-haspopup="dialog" aria-expanded="false"><span class="cap-token" style="--pc:${seatColors[i]}"></span></button>`
    :`<span class="cap-token" style="--pc:${seatColors[i]}" aria-hidden="true"></span>`;
  const roster=members.map((m,i)=>`<li class="lb-seat${m.clientId===mp.clientId?" is-me":""}" style="--pc:${seatColors[i]};--i:${i}">${token(m,i)}<span class="lb-who"><strong>${escapeHtml(m.name||"Player")}</strong><small>${m.host?'<b class="lb-tag is-host">Host</b>':"Player"}${m.clientId===mp.clientId?'<b class="lb-tag">You</b>':""}</small></span><span class="lb-seat-no">${String(i+1).padStart(2,"0")}</span></li>`).join("");
  const emptySeats=Array.from({length:Math.max(0,8-ownCount)},(_,i)=>`<li class="lb-seat is-open" style="--i:${ownCount+i}"><span class="lb-open-dot" aria-hidden="true"></span><span class="lb-who"><strong>Open seat</strong></span><span class="lb-seat-no">${String(ownCount+i+1).padStart(2,"0")}</span></li>`).join("");
  const codeTiles=String(room||"······").split("").map((ch,i)=>`<span class="lb-code-tile" style="--i:${i}">${escapeHtml(ch)}</span>`).join("");
  const kicker=preview?"Lobby preview":connecting?"Connecting":"Multiplayer room";
  modalRoot.innerHTML=`<div class="modal-bg lb-screen${connecting?" is-connecting":""}"><section class="lb-stage" role="dialog" aria-modal="true" aria-labelledby="capitalRoomTitle">
  <div class="lb-main">
    <p class="lb-kicker"><span class="lb-live" aria-hidden="true"></span>${kicker}<span class="lb-kicker-extra"> · 2 to 8 players</span></p>
    <h2 class="lb-title" id="capitalRoomTitle">${connecting?"Opening your room":"Gather around the table"}</h2>
    <p class="lb-sub">${connecting?"The room is being prepared. Stay here, it takes a few seconds.":"Send the code to your friends. Everyone who joins takes a seat at the table, and the host starts the game."}</p>
    <div class="lb-code">
      <span class="lb-label">${preview?"Sample room code":"Room code"}</span>
      <div class="lb-code-tiles" aria-label="Room code ${escapeHtml(String(room||"").split("").join(" "))}">${codeTiles}</div>
      <div class="lb-code-actions"><button class="btn ${ownCount<2?"yes":"no"} lb-btn" id="mpCopyCode" type="button" ${preview||connecting?"disabled":""}>Copy code</button><button class="btn no lb-btn" id="mpCopyInvite" type="button" ${preview||connecting?"disabled":""}>Copy invite link</button></div>
    </div>
    <div class="lb-rules"><div><span class="lb-label">Room rules</span><strong>${escapeHtml(gameSettingsSummary(gameSettings))}</strong></div><button class="btn no lb-btn lb-btn-sm" id="mpSettings" type="button" ${preview?"disabled":""}>${mp.host?"Edit rules":"View rules"}</button></div>
  </div>
  <aside class="lb-panel" aria-label="Players in this room">
    <div class="lb-panel-head"><h3>Players</h3><span><b>${ownCount}</b> / 8 seats</span></div>
    <ol class="lb-seats">${roster}${emptySeats}</ol>
    <p class="lb-status" role="status"><span class="lb-status-dot" aria-hidden="true"></span>${status}</p>
    <div class="lb-actions"><button class="btn no lb-btn" id="mpLeave" type="button">${preview?"Back":"Leave room"}</button><button class="btn yes lb-btn" id="mpStart" type="button" ${ready?"":"disabled"}>${preview?"Preview only":mp.host?"Start game":"Waiting for host"}</button></div>
  </aside>
</section></div>`;
  modalOpen=true;modalKind=preview?"mpLobbyPreview":"mpLobby";
  const copyCode=()=>mpCopyRoomCode();
  if(!preview){
    modalRoot.querySelector("#mpCopyCode")?.addEventListener("click",copyCode);
    modalRoot.querySelector("#mpMyToken")?.addEventListener("click",e=>capOpenColorPicker(e.currentTarget,{current:myColor,taken:takenByOthers,onPick:mpPickColor}));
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
