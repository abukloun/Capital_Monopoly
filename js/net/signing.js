"use strict";
/* ---------- Signed multiplayer messages ----------
   Realtime broadcast does not tell a receiver who sent a message: the sender
   id inside it is whatever the sending browser wrote there. On its own that
   let any room member act on another player's turn, or pose as the host and
   publish a made-up game state.

   Every tab now makes an ECDSA P-256 key pair whose private half never leaves
   the browser, and registers the public half in room_keys under its own
   anonymous Supabase user. Row-level security only lets a user write rows
   for themselves, so a client id, once registered, is bound to one user and
   one key. Every message is signed; receivers check the signature against the
   key registered for the claimed sender and drop anything that does not
   verify. The registration order (seq, assigned by the database) is also what
   the host election sorts on, so a late joiner cannot pick an id that sorts
   first and jump the queue.

   If the database has no room_keys table yet (migration not applied), the
   room runs exactly as before and the console says so. */
const MP_SEC_KEY_ALGO={name:"ECDSA",namedCurve:"P-256"};
const MP_SEC_SIGN_ALGO={name:"ECDSA",hash:"SHA-256"};
const mpSec={mode:"legacy",room:"",uid:null,ownerId:null,keyPair:null,publicJwk:null,keys:new Map(),refreshTask:null,lastRefreshAt:0,sendChain:Promise.resolve(),recvChain:Promise.resolve()};
function mpSecActive(){return mpSec.mode==="secure"&&mpSec.room===mpServerRoomCode();}
function mpSecB64(buf){let s="";const b=new Uint8Array(buf);for(let i=0;i<b.length;i++)s+=String.fromCharCode(b[i]);return btoa(s);}
function mpSecUnB64(str){const s=atob(String(str||""));const b=new Uint8Array(s.length);for(let i=0;i<s.length;i++)b[i]=s.charCodeAt(i);return b;}
async function mpSecEnsureKeyPair(){
  if(mpSec.keyPair)return mpSec.keyPair;
  const pair=await crypto.subtle.generateKey(MP_SEC_KEY_ALGO,false,["sign","verify"]);
  mpSec.publicJwk=await crypto.subtle.exportKey("jwk",pair.publicKey);
  mpSec.keyPair=pair;
  return pair;
}
function mpSecIsMissingTable(error){return /42P01|PGRST205|PGRST202|could not find|does not exist/i.test(String(error?.code||"")+" "+String(error?.message||""));}
/* Register this tab's key for the room. Returns "secure", or "legacy" when the
   database predates signed rooms. */
async function mpSecRegister(){
  const code=mpServerRoomCode();
  mpSec.mode="legacy";mpSec.room=code;mpSec.keys.clear();mpSec.ownerId=null;mpSec.lastRefreshAt=0;
  if(!window.crypto?.subtle){console.warn("CAPITAL: WebCrypto unavailable, multiplayer messages are unsigned");return "legacy";}
  const client=await mpLoadSupabase();
  const {data:authData,error:authError}=await client.auth.getUser();
  if(authError||!authData?.user)throw authError||new Error("Anonymous sign-in is required");
  mpSec.uid=authData.user.id;
  await mpSecEnsureKeyPair();
  const row={room_code:code,client_id:mp.clientId,user_id:mpSec.uid,public_key:JSON.stringify(mpSec.publicJwk)};
  let {error}=await client.from("room_keys").upsert(row,{onConflict:"room_code,client_id"});
  if(error&&mpSecIsMissingTable(error)){
    console.warn("CAPITAL: room_keys table missing - apply supabase/migrations/20261129_signed_room_messages.sql to sign multiplayer messages");
    return "legacy";
  }
  if(error&&(error.code==="42501"||error.code==="23505")){
    // This client id is registered to a different user (storage was cleared
    // since). Take a fresh id rather than fight over the old one.
    const old=mp.clientId;
    mp.clientId="c_"+Array.from(crypto.getRandomValues(new Uint8Array(6)),b=>b.toString(36).padStart(2,"0")).join("").slice(0,10);
    if(mp.hostId===old)mp.hostId=mp.clientId;
    (mp.members||[]).forEach(m=>{if(m.clientId===old)m.clientId=mp.clientId;});
    mpPersistSession();
    row.client_id=mp.clientId;
    ({error}=await client.from("room_keys").upsert(row,{onConflict:"room_code,client_id"}));
  }
  if(error)throw error;
  mpSec.mode="secure";
  await mpSecRefreshKeys(true);
  return "secure";
}
/* Load every registered key in the room, plus the room owner. Throttled: an
   unknown sender triggers at most one reload a second. */
function mpSecRefreshKeys(force=false){
  if(mpSec.refreshTask)return mpSec.refreshTask;
  if(!force&&Date.now()-mpSec.lastRefreshAt<1000)return Promise.resolve(false);
  const code=mpSec.room;
  mpSec.refreshTask=(async()=>{
    const client=await mpLoadSupabase();
    const [{data:rows,error},{data:room}]=await Promise.all([
      client.from("room_keys").select("client_id,user_id,public_key,seq").eq("room_code",code),
      client.from("rooms").select("owner_id").eq("code",code).limit(1)
    ]);
    if(error)throw error;
    if(code!==mpSec.room)return false;
    mpSec.ownerId=room?.[0]?.owner_id||null;
    for(const r of rows||[]){
      const known=mpSec.keys.get(r.client_id);
      if(known&&known.raw===r.public_key&&known.userId===r.user_id){known.seq=Number(r.seq)||0;continue;}
      try{
        const key=await crypto.subtle.importKey("jwk",JSON.parse(r.public_key),MP_SEC_KEY_ALGO,false,["verify"]);
        mpSec.keys.set(r.client_id,{key,raw:r.public_key,userId:r.user_id,seq:Number(r.seq)||0});
      }catch(e){console.warn("CAPITAL: unusable key for",r.client_id,e);}
    }
    return true;
  })().catch(e=>{console.warn("CAPITAL key refresh failed",e);return false;}).finally(()=>{mpSec.lastRefreshAt=Date.now();mpSec.refreshTask=null;});
  return mpSec.refreshTask;
}
/* Sign and send in call order: signing is asynchronous, and the game relies on
   messages from one sender arriving in the order they were sent. */
function mpSecSend(channel,message,onResult){
  const body=JSON.stringify(message);
  const pair=mpSec.keyPair;
  mpSec.sendChain=mpSec.sendChain.then(async()=>{
    const sig=await crypto.subtle.sign(MP_SEC_SIGN_ALGO,pair.privateKey,new TextEncoder().encode(body));
    const result=await channel.send({type:"broadcast",event:"capital",payload:{_capitalSender:message._capitalSender,_s:body,_g:mpSecB64(sig)}});
    onResult(result,null);
  }).catch(e=>onResult(null,e));
}
async function mpSecVerify(payload){
  const sender=String(payload?._capitalSender||"");
  if(!sender||typeof payload._s!=="string"||typeof payload._g!=="string")return null;
  const check=async entry=>{
    if(!entry)return false;
    try{return await crypto.subtle.verify(MP_SEC_SIGN_ALGO,entry.key,mpSecUnB64(payload._g),new TextEncoder().encode(payload._s));}catch(_){return false;}
  };
  let ok=await check(mpSec.keys.get(sender));
  // Unknown sender, or a sender who reloaded and registered a new key since
  // the cache was filled: reload the keys once and check again.
  if(!ok){await mpSecRefreshKeys();ok=await check(mpSec.keys.get(sender));}
  if(!ok)return null;
  const msg=JSON.parse(payload._s);
  // The signed body must name the same sender as the envelope.
  if(String(msg?._capitalSender||"")!==sender)return null;
  return msg;
}
/* Messages are verified one after another so a slow key lookup can never let
   a later message overtake an earlier one. */
function mpSecReceive(payload,deliver){
  mpSec.recvChain=mpSec.recvChain.then(async()=>{
    const msg=await mpSecVerify(payload);
    if(!msg){console.warn("CAPITAL: dropped a message that failed signature check from",payload?._capitalSender);return;}
    deliver(msg);
  }).catch(e=>console.warn("CAPITAL verify failed",e));
}
/* Whether a client may be trusted as host when this client has not yet heard
   from one. Presence metadata is written by each client about itself, so a
   "host" flag there proves nothing; the database's room owner and the
   registration order do. */
function mpSecMayBeHost(clientId){
  if(!mpSecActive())return true;
  const entry=mpSec.keys.get(String(clientId||""));
  if(!entry)return false;
  if(mpSec.ownerId&&entry.userId===mpSec.ownerId)return true;
  return mpElectedHostId(null)===String(clientId);
}
/* Election order: database registration order when rooms are signed, so
   nobody can choose an id that wins; plain id order otherwise. */
function mpSecElectionOrder(ids){
  if(!mpSecActive())return ids.sort();
  const seq=id=>{const e=mpSec.keys.get(id);return e?e.seq:Number.MAX_SAFE_INTEGER;};
  return ids.sort((a,b)=>seq(a)-seq(b)||(a<b?-1:a>b?1:0));
}
