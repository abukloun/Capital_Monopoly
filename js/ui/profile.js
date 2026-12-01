"use strict";
/* ---------- Remember me ----------
   Not a login: it remembers the nickname, table size, starting cash and the
   last room, so "Return to room" can bring a player back to a game using the
   server copy of its state. */
const PROFILE_KEY="capital.profile.v1";
const PROFILE_ROOM_TTL=7*24*60*60*1000;   // forget a room after a week
let profileCache=null;
function profileGet(){
  if(profileCache)return profileCache;
  try{
    const raw=localStorage.getItem(PROFILE_KEY);
    profileCache=raw?(JSON.parse(raw)||{}):{};
  }catch(_){profileCache={};}
  return profileCache;
}
function profileSet(patch){
  try{
    const next={...profileGet(),...patch};
    // Never store a blank name: an empty nickname is worse than the default
    // one it replaced, and it would show up pre-filled in every dialog.
    if(next.name!=null&&!String(next.name).trim())delete next.name;
    profileCache=next;
    localStorage.setItem(PROFILE_KEY,JSON.stringify(next));
    return next;
  }catch(_){return profileGet();}
}
function profileForgetRoom(){
  try{const p={...profileGet()};delete p.room;delete p.roomAt;profileCache=p;localStorage.setItem(PROFILE_KEY,JSON.stringify(p));}catch(_){}
}
function profileRoom(){
  const p=profileGet();
  const room=String(p.room||"").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6);
  if(room.length!==6)return "";
  const at=Number(p.roomAt)||0;
  if(!at||Date.now()-at>PROFILE_ROOM_TTL)return "";
  return room;
}
function profileRememberRoom(code){
  const room=String(code||"").toUpperCase().replace(/[^A-Z0-9]/g,"").slice(0,6);
  if(room.length!==6)return;
  profileSet({room:room,roomAt:Date.now()});
}
function profileColor(){
  const c=profileGet().color;
  return PLAYER_COLORS.includes(c)?c:PLAYER_COLORS[0];
}
function profileNickname(){
  const n=String(profileGet().name||"").trim().slice(0,16);
  return n||"";
}
/* Returning to a previous room is explicit. Silently restoring a local
   session on page load can occupy the multiplayer controls before the player
   has a chance to create or join the room they actually want. */
function profileRenderResume(){
  const btn=document.getElementById("btnResumeRoom");
  if(!btn)return;
  const room=profileRoom();
  if(!room){btn.style.display="none";btn.textContent="";return;}
  btn.style.display="";
  btn.innerHTML=`<span>${"Return to room"} <b>${escapeHtml(room)}</b></span>`;
}
function profileBind(){
  // The nickname field is the one piece of identity the game has, so it is
  // both read from and written to the profile.
  const nick=document.getElementById("nickInput");
  if(nick){
    const remembered=profileNickname();
    if(remembered)nick.value=remembered;
    nick.addEventListener("change",()=>profileSet({name:nick.value}));
    nick.addEventListener("blur",()=>profileSet({name:nick.value}));
  }
  const resume=document.getElementById("btnResumeRoom");
  if(resume)resume.addEventListener("click",()=>{
    const room=profileRoom();
    if(!room)return;
    const stored=mpStoredSessionUsable();
    if(stored&&stored.room===room){mpConnect(room,!!stored.host,stored.name||profileNickname()||"Player",true);return;}
    mpJoin(room,profileNickname());
  });
  profileRenderResume();
}
