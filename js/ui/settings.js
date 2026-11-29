"use strict";
/* ---------- Game settings window (lobby / setup screen) ----------
   The host edits; everyone else sees the same values read-only. Nothing here
   touches game state directly - Save goes through applyGameSettings, which is
   the single writer, and the host broadcasts the result to the room. */
function openGameSettings(editable=true){
  /* Room rules are ALWAYS a standalone layer while a multiplayer room is
     active. Two things write to modalRoot independently of the user:
     the host/guest flow draws its lobby after the async subscribe resolves,
     and any incoming state redraws the lobby. Anything rendered into
     modalRoot here would be wiped by the next one of those, and its own
     close path would wipe the lobby in return. The layer is closed only by
     its own buttons, and only modalRoot's owner clears modalRoot. */
  if(mp.active)return openGameSettingsLayer(editable);
  return openGameSettingsIn(null,editable);
}
function openGameSettingsLayer(editable){
  let layer=document.getElementById("capitalSettingsLayer");
  if(!layer){
    layer=document.createElement("div");
    layer.id="capitalSettingsLayer";
    document.body.appendChild(layer);
  }
  return openGameSettingsIn(layer,editable);
}
function closeGameSettingsLayer(){document.getElementById("capitalSettingsLayer")?.remove();}
function openGameSettingsIn(container,editable){
  const root=container||modalRoot;
  const layered=!!container;
  const canEdit=!!editable&&(!mp.active||mp.host);
  const draft={...gameSettings};
  const tabs=[["general","General","🏠"],["economy","Economy","💰"],["rules","Gameplay Rules","📜"],["bots","Bots","🤖"]];
  let tab="general";
  const close=()=>{
    if(layered)closeGameSettingsLayer();
    else{clearModal();modalOpen=false;modalKind=null;}
  };
  const save=()=>{
    applyGameSettings(draft);close();
    toast("Game rules saved.","good");
    if(mp.active&&mp.host)mpSend({kind:"lobbySettings",settings:gameSettings});
  };
  const row=(label,ctl,hint,icon="⚙️")=>`<div class="gs-row"><div class="gs-row-icon" aria-hidden="true">${icon}</div><div class="gs-row-text"><b>${label}</b>${hint?`<small>${hint}</small>`:""}</div><div class="gs-row-ctl">${ctl}</div></div>`;
  const sel=(id,opts,val)=>`<select class="gs-input" id="${id}" ${canEdit?"":"disabled"}>${opts.map(o=>`<option value="${o[0]}"${String(val)===String(o[0])?" selected":""}>${o[1]}</option>`).join("")}</select>`;
  const tog=(id,on)=>`<button type="button" class="gs-toggle${on?" on":""}" id="${id}" role="switch" aria-checked="${!!on}" ${canEdit?"":"disabled"}><i></i></button>`;
  const num=(id,val,min,max,step)=>`<input type="number" class="gs-input" id="${id}" value="${val}" min="${min}" max="${max}" step="${step}" ${canEdit?"":"disabled"}>`;
  const bindNum=(id,key,min,max)=>{const el=root.querySelector("#"+id);if(!el)return;el.addEventListener("change",()=>{draft[key]=Math.min(max,Math.max(min,Math.round(Number(el.value)||0)));el.value=draft[key];});};
  const bindSel=(id,key,cast)=>{const el=root.querySelector("#"+id);if(!el)return;el.addEventListener("change",()=>{draft[key]=cast?Number(el.value):el.value;});};
  const bindTog=(id,key)=>{const el=root.querySelector("#"+id);if(!el)return;el.addEventListener("click",()=>{draft[key]=!draft[key];el.classList.toggle("on",draft[key]);el.setAttribute("aria-checked",String(!!draft[key]));});};
  const renderBody=()=>{
    const body=root.querySelector("#gsBody");if(!body)return;
    if(tab==="general"){
      body.innerHTML=
        row("Starting cash",sel("gsCash",[["500","$500"],["1000","$1,000"],["1500","$1,500"],["2000","$2,000"],["3000","$3,000"]],draft.startingCash),"Each player begins with this amount.","💵")+
        row("Randomize player order",tog("gsRandom",draft.randomizePlayerOrder),"Shuffle the seating order at the start of every match.","🔀")+
        row("Pass Start bonus",num("gsGo",draft.goBonus,0,2000,50),`Paid when passing GO. Landing exactly on GO pays 1.5× ($${Math.round((Number(draft.goBonus)||0)*1.5)}).`,"➜")+
        row("Turn timer",sel("gsTimer",[[0,"Off"],["60","60 seconds"],["90","90 seconds"],["120","120 seconds"],["180","180 seconds"]],draft.turnTimer),"The host auto-rolls and ends idle turns. Never bids in auctions.","⏱");
      bindSel("gsCash","startingCash",true);bindTog("gsRandom","randomizePlayerOrder");bindNum("gsGo","goBonus",0,2000);bindSel("gsTimer","turnTimer",true);
    }else if(tab==="economy"){
      body.innerHTML=
        row("Jail fine",num("gsJail",draft.jailFine,0,1000,10),"Cost to pay your way out of Jail.","🔒")+
        row("Income tax",sel("gsTaxMode",[["flat","Fixed amount"],["percent","Percent of cash"]],draft.incomeTaxMode),"Applies to the Income Tax tile only.","🧾")+
        (draft.incomeTaxMode==="percent"?row("Tax percent",num("gsTaxPct",draft.incomeTaxPercent,1,50,1),"Charged on the payer's current cash.","🧾"):"");
      bindNum("gsJail","jailFine",0,1000);bindSel("gsTaxMode","incomeTaxMode",false);bindNum("gsTaxPct","incomeTaxPercent",1,50);
    }else if(tab==="rules"){
      body.innerHTML=
        row("x2 rent on full-set properties",tog("gsMono",draft.doubleRentOnMonopoly),"Owning every property in a colour group doubles its base rent.","🏘️")+
        row("Vacation Cash",tog("gsPot",draft.freeParkingPot),"Taxes and fixed bank fees paid on their board squares go into a shared fund. The first player to land on Vacation collects it.","🏖️")+
        row("Auction",tog("gsAuction",draft.auctionOnDecline),"A property the landing player declines to buy is auctioned to the table.","🔨")+
        row("Collect rent while in Jail",tog("gsJailRent",draft.rentWhileInJail),"Turn off so that properties collect nothing while their owner sits in Jail.","⛓️")+
        row("Mortgage",tog("gsMortgage",draft.mortgageEnabled),"Mortgage a property for half its price; mortgaged property collects no rent.","🏦")+
        row("Even build",tog("gsEven",draft.evenBuild),"Houses and hotels must be built and sold evenly across a colour group.","🏗️")+
        row("Late-game rent boost",tog("gsBoost",draft.lateGameRentBoost),"After 20 rounds, or when the table runs low on cash, all rents rise by 25%.","⚡");
      bindTog("gsMono","doubleRentOnMonopoly");bindTog("gsPot","freeParkingPot");bindTog("gsAuction","auctionOnDecline");bindTog("gsJailRent","rentWhileInJail");bindTog("gsMortgage","mortgageEnabled");bindTog("gsEven","evenBuild");bindTog("gsBoost","lateGameRentBoost");
    }else{
      body.innerHTML=
        row("Bot difficulty",sel("gsBot",[["easy","Easy"],["normal","Normal"],["hard","Hard"]],draft.botDifficulty),"Easy bots bid and build more cautiously; hard bots push harder.","🤖")+
        `<div class="gs-row"><div class="gs-row-icon">ℹ️</div><div class="gs-row-text"><small>Bots use the built-in personalities. This only tunes how aggressively they buy, bid and build.</small></div></div>`;
      bindSel("gsBot","botDifficulty",false);
    }
  };
  const renderTabs=()=>{
    const el=root.querySelector("#gsTabs");if(!el)return;
    el.innerHTML=tabs.map(t=>`<button type="button" class="gs-tab${tab===t[0]?" sel":""}" data-tab="${t[0]}"><span class="gs-tab-ico" aria-hidden="true">${t[2]}</span>${t[1]}</button>`).join("");
    el.querySelectorAll(".gs-tab").forEach(b=>b.addEventListener("click",()=>{tab=b.dataset.tab;renderTabs();renderBody();}));
  };
  root.innerHTML=`<div class="modal-bg capital-settings-bg"><div class="modal capital-settings-modal"><div class="capital-settings-head"><div><div class="capital-settings-kicker">${"GAME SETTINGS"}</div><h3>${"Room rules"}</h3></div><button class="btn no capital-settings-x" id="gsClose">✕</button></div><div class="capital-settings-tabs" id="gsTabs"></div><div class="capital-settings-body" id="gsBody"></div><div class="capital-settings-foot"><span class="capital-settings-note">${canEdit?(mp.active?"Host only — every player receives the same rules.":"Applies to the next game you start."):"Only the host can change the rules."}</span><div class="modal-btns">${canEdit?`<button class="btn no" id="gsCancel">${"Cancel"}</button><button class="btn yes" id="gsSave">${"Save rules"}</button>`:`<button class="btn no" id="gsCancel">${"Close"}</button>`}</div></div></div></div>`;
  if(!layered){modalOpen=true;modalKind="gsheet";updateBadge();}
  root.querySelector("#gsClose").onclick=close;
  root.querySelector("#gsCancel").onclick=close;
  if(canEdit)root.querySelector("#gsSave").onclick=save;
  renderTabs();renderBody();
}
function mpCopyText(text){
  const value=String(text||"");
  if(!value)return Promise.resolve(false);
  if(navigator.clipboard?.writeText)return navigator.clipboard.writeText(value).then(()=>true).catch(()=>false);
  try{
    const ta=document.createElement("textarea");ta.value=value;ta.setAttribute("readonly","");ta.style.position="fixed";ta.style.opacity="0";document.body.appendChild(ta);ta.select();const ok=document.execCommand("copy");ta.remove();return Promise.resolve(ok);
  }catch(e){return Promise.resolve(false);}
}
function mpCopyRoomCode(showToast=true){
  return mpCopyText(mp.room).then(ok=>{if(showToast)toast(ok?("Room code copied."):("Copy failed. Click the code again."),ok?"ok":"warn");return ok;});
}
function mpInviteLink(){return location.href.split(/[?#]/)[0]+"?room="+encodeURIComponent(mp.room);}
function mpRoomFromUrl(){try{const raw=new URLSearchParams(location.search).get("room")||"";const code=raw.trim().toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6);return code.length===6?code:"";}catch(e){return "";}}
function mpBootstrapTransport(){
  mpLoadSupabase().catch(e=>console.error("CAPITAL Supabase preload failed",e));
  const code=mpRoomFromUrl();
  if(code)setTimeout(()=>{if(!mp.active&&!modalOpen)mpJoin(code);},500);
}
function mpHandleChannelStatus(status){
  if(status==="SUBSCRIBED"){
    clearTimeout(mpReconnectTimer);mpReconnectTimer=null;
    mp.connected=true;
    mp.awaitingSnapshot=!mp.host&&mpGameRunning();
    if(mp.resyncTimer)clearTimeout(mp.resyncTimer);
    mp.resyncTimer=null;
    mp.channel.track(mpLocalPresence()).catch(()=>{});
    if(mp.host){
      // A host resuming a stored session has not confirmed it still holds
      // authority yet. mpConnect owns that path end to end; acting here as well
      // would publish a snapshot before the check had run.
      if(mp.restorePending)return;
      if(!mp.connecting&&mpGameRunning()){
        const epoch=mp.transportEpoch,channel=mp.channel;
        mp.restorePending=true;
        mpServerLoadState().then(saved=>{
          if(!mp.active||epoch!==mp.transportEpoch||mp.channel!==channel)return;
          mp.restorePending=false;
          if(!mp.host)return;
          if(saved?.hostClientId!==mp.clientId&&Number(saved?.authorityTerm)>mp.authorityTerm){
            mp.authorityTerm=Number(saved.authorityTerm);mpStepDownHost(saved.hostClientId);return;
          }
          mp.hostId=mp.clientId;mpPublishSnapshot(true);mpStartRealtimeHeartbeat();
        });
        return;
      }
      mp.hostId=mp.clientId;
      mpRefreshMembersFromPresence(false);if(mpGameRunning())mpPublishSnapshot(true);else mpShowLobby();mpStartRealtimeHeartbeat();
    }
    else{
      setTimeout(()=>{if(mp.active&&mp.connected&&!mp.host)mpSend({kind:"join",member:mpLocalPresence(),wantSnapshot:true});},80);
      mpRequestSync();
    }
    return;
  }
  if(status==="CHANNEL_ERROR"||status==="TIMED_OUT"||status==="CLOSED"){
    mp.connected=false;
    mp.awaitingSnapshot=!mp.host&&mpGameRunning();
    if(!mp.active)return;
    mpStopRealtimeHeartbeat();
    if(!mpReconnectTimer&&!mp.connecting){
      mpReconnectTimer=setTimeout(()=>{mpReconnectTimer=null;if(mp.active)mpReconnectChannel();},1500);
    }
  }
}
/* deadlineMs exists because a retry is a different kind of question.

   The first subscribe is allowed the full 15s, because a cold realtime edge on
   the free tier genuinely can take that long and failing a healthy join is worse
   than making someone wait. A retry is only asking "is it still broken?", and
   there is no reason to make a player stare at a spinner for another 15s per
   attempt to learn that the answer has not changed. */
function mpSubscribeChannel(deadlineMs=15000){
  // One subscription attempt owns the channel. Old callbacks cannot mutate a
  // replacement room, and CLOSED from deliberate removal is ignored.
  if(mp.subscribeTask)return mp.subscribeTask;
  const epoch=mp.transportEpoch;
  const task=(async()=>{
    const client=await mpLoadSupabase();
    if(!mp.active||epoch!==mp.transportEpoch)throw new Error("cancelled");
    const old=mp.channel;mp.channel=null;
    if(old)await client.removeChannel(old);
    if(!mp.active||epoch!==mp.transportEpoch)throw new Error("cancelled");
    const channel=client.channel(mpChannelName(),{config:{private:mpSecureRoomAuth,broadcast:{self:false,ack:true},presence:{key:mp.clientId}}});
    mp.channel=channel;
    const current=()=>mp.active&&mp.transportEpoch===epoch&&mp.channel===channel;
    channel.on("broadcast",{event:"capital"},({payload})=>{
      if(!current()||payload?._capitalSender===mp.clientId)return;
      const deliver=msg=>{
        if(!current())return;
        try{mpHandle(msg);}catch(e){console.error("CAPITAL message failed",e);if(!mp.host)mpRequestSync();}
      };
      // Signed rooms accept signed messages only; an unsigned one is a forgery
      // or a stale client, and is dropped either way.
      if(mpSecActive()){if(payload&&typeof payload._s==="string")mpSecReceive(payload,deliver);return;}
      deliver(payload);
    });
    for(const event of ["sync","join","leave"]){
      channel.on("presence",{event},()=>{
        if(!current())return;
        if(event!=="leave"&&mpSecActive())mpSecRefreshKeys();
        mpRefreshMembersFromPresence(!!mp.host);
        if(event==="leave"&&mp.host)mpScheduleRosterCheck();
      });
    }
    try{
      await new Promise((resolve,reject)=>{
        let settled=false,timer=null;
        const finish=(error)=>{
          if(settled)return;settled=true;clearTimeout(timer);
          if(mp.cancelSubscribe===cancel)mp.cancelSubscribe=null;
          error?reject(error):resolve();
        };
        const cancel=()=>finish(new Error("cancelled"));
        mp.cancelSubscribe=cancel;
        timer=setTimeout(()=>finish(new Error("supabase-subscribe-timeout")),deadlineMs);
        channel.subscribe((status,subscribeError)=>{
          if(!current())return;
          if(status==="SUBSCRIBED"){
            mpHandleChannelStatus(status);finish();
          }else if(["CHANNEL_ERROR","TIMED_OUT","CLOSED"].includes(status)){
            mp.connected=false;
            const failure=new Error(`${status}: ${String(subscribeError?.message||subscribeError||"Realtime authorization or transport failed")}`);
            failure.code=subscribeError?.code||status;
            failure.status=subscribeError?.status;
            if(!settled)finish(failure);else mpHandleChannelStatus(status);
          }
        });
      });
      return channel;
    }catch(e){
      if(mp.channel===channel){mp.channel=null;mp.connected=false;}
      await client.removeChannel(channel).catch(()=>{});
      throw e;
    }
  })();
  mp.subscribeTask=task;
  task.finally(()=>{if(mp.subscribeTask===task)mp.subscribeTask=null;}).catch(()=>{});
  return task;
}
async function mpReconnectChannel(){
  if(!mp.active||mp.connecting)return false;
  const epoch=mp.transportEpoch;
  try{await mpSubscribeChannel();}
  catch(e){console.warn("CAPITAL Supabase reconnect failed",e);if(mp.active&&epoch===mp.transportEpoch)mpReconnectTimer=setTimeout(()=>{mpReconnectTimer=null;mpReconnectChannel();},3000);}
}
function mpTeardownTransport(delay=0){
  mpFlushLocalSave();mpServerCancelSave();
  mpStopRealtimeHeartbeat();
  mpStopHostWatch();
  if(mpReconnectTimer){clearTimeout(mpReconnectTimer);mpReconnectTimer=null;}
  if(mpPresenceTimer){clearTimeout(mpPresenceTimer);mpPresenceTimer=null;}
  if(mp.resyncTimer){clearTimeout(mp.resyncTimer);mp.resyncTimer=null;}
  mp.transportEpoch++;
  mp.cancelSubscribe?.();mp.cancelSubscribe=null;mp.subscribeTask=null;
  clearTimeout(mpExitTimer);mpExitTimer=null;
  const channel=mp.channel,client=mpSupabaseClient;
  mp.active=false;mp.connected=false;mp.connecting=false;mp.awaitingSnapshot=false;mp.channel=null;
  const close=async()=>{try{if(channel&&client)await client.removeChannel(channel);}catch(_){} };
  if(delay>0)setTimeout(close,delay);else close();
}
/* Subscribe, but do not give up on the first failure.

   The realtime service is the only thing standing between two people and a
   game, and it is the part that blips: a restarting edge, a cold start on the
   free tier, or a 5xx from the edge all fail the FIRST subscribe and succeed on
   the second. Before this, a single failure tore the transport down and left the
   player with no multiplayer at all until they reloaded.

   Each attempt still removes the previous channel before making a new one
   (mpSubscribeChannel does that), so a retry cannot stack subscriptions. */
async function mpSubscribeWithRetry(tries){
  const epoch=mp.transportEpoch;
  let last=null;
  for(let i=0;i<tries;i++){
    if(!mp.active||epoch!==mp.transportEpoch)throw new Error("cancelled");
    try{return await mpSubscribeChannel(i===0?15000:6000);}
    catch(e){
      last=e;
      // Not a transient blip: no SDK, no transport. Retrying cannot help.
      if(/SDK could not load|client unavailable/i.test(String(e?.message||e)))throw e;
      if(i<tries-1)await new Promise(r=>setTimeout(r,800*(i+1)));
    }
  }
  throw last||new Error("subscribe failed");
}
// Subscription errors do not tell us whether the network or the service failed.

function mpConnectionFailed(room,name,host,err){
  const msg=String(err?.message||err||"");
  const sdk=/SDK could not load/i.test(msg);
  const anonymousDisabled=/anonymous_provider_disabled|anonymous sign-in.*disabled|anonymous sign-ins.*disabled/i.test(msg);
  const status=Number(err?.status||err?.statusCode||0);
  const accessDenied=status===401||status===403||/permission denied|not authorized|unauthorized|rls/i.test(msg);
  const timedOut=status===408||status===504||/timeout|timed out|timed-out|channel_error|temporarily unavailable|connection refused|failed to fetch/i.test(msg);
  const code=String(err?.code||"").trim();
  const head=anonymousDisabled?"Anonymous sign-in is not enabled for this game yet.":sdk?"The multiplayer library could not load.":"Could not connect to multiplayer.";
  const body=anonymousDisabled?"Enable Anonymous Sign-Ins in Supabase Auth settings, then try again.":accessDenied?"Supabase denied room access. Check anonymous sign-in and the room membership / Realtime policies.":timedOut?"Supabase did not answer in time. The game will retry temporary Auth and database errors; use Retry to reconnect.":"Check the connection and try again. Supabase returned: "+(msg||"unknown connection error");
  const detail=code&&code!==msg?`<small class="capital-mp-error-code">${escapeHtml(code)}${status?` · HTTP ${status}`:""}</small>`:status?`<small class="capital-mp-error-code">HTTP ${status}</small>`:"";
  modalOpen=true;modalKind="mpError";updateBadge();
  modalRoot.innerHTML=`<div class="modal-bg capital-mp-bg"><div class="modal capital-mp-modal" role="dialog" aria-modal="true">
    <div style="font-size:11px;letter-spacing:.16em;color:#ff8a96;font-weight:900">${"CONNECTION FAILED"}</div>
    <h3 style="margin:6px 0 6px">${escapeHtml(String(room||""))}</h3>
    <p style="margin:0 0 4px;color:#dbe2ec;line-height:1.5">${escapeHtml(head)}</p>
    <p style="margin:0;font-size:12px;color:#8d9ab0;line-height:1.5;overflow-wrap:anywhere">${escapeHtml(body)}</p>${detail}
    <div class="modal-btns" style="margin-top:16px">
      <button class="btn no" id="mpErrLeave">${"Back"}</button>
      <button class="btn yes" id="mpErrRetry">${"Try again"}</button>
    </div></div></div>`;
  modalRoot.querySelector("#mpErrLeave")?.addEventListener("click",()=>{clearModal();modalOpen=false;modalKind=null;});
  modalRoot.querySelector("#mpErrRetry")?.addEventListener("click",()=>{
    clearModal();modalOpen=false;modalKind=null;
    mpConnect(room,host,name);
  });
}
