"use strict";

/* ---------- Sound + external music ---------- */
let musicEl=null;
/* Music gain.
   The theme is mastered near full scale, and HTMLMediaElement.volume is a
   linear amplitude multiplier. That made the slider almost useless: 10% was
   already "too loud" while 40% was painful, because 10% of a hot master is
   only 20dB down and the usable range was crushed into the top of the fader.

   Squaring maps the slider onto a perceptual curve instead:
       10% ->  1%  (-40dB)  properly quiet
       40% -> 16%  (-16dB)  a normal background level
      100% ->100%           still available for people who want it loud
   A squared fader is what a mixing desk gives you, and it makes the number on
   the slider mean what the listener expects it to mean. */
const cap3dDefaultMusicVolume=0.40;
const cap3dDefaultSfxVolume=0.55;
/* One fader curve for both sliders.
   The music side got the perceptual curve first; the effects side was left
   linear, which is why 30% on the effects slider was reported as deafening
   while the same 30% on music was reasonable. Linear 30% is -10dB of
   amplitude, and every wav effect is mastered to a 0.96 peak, so 30% played
   the effects at -13.5dBFS, on top of the theme. Same number, wildly
   different result, because one fader was curved and the other was not. */
function faderCurve(v){return Math.pow(Math.max(0,Math.min(1,v)),1.7);}
function musicGain(){
  // 1.35 rather than a hard square: keeps the top of the fader usable while
  // still collapsing the bottom into true quiet.
  return faderCurve(musicVolume);
}
/* Effects sit under the music in a normal mix rather than over it. The
   constant is the calibration: the effect files are hot masters, so without
   it even a moderate slider value puts transients above the theme. */
const cap3dSfxCalibration=0.7;
function sfxGain(){return faderCurve(sfxVolume)*cap3dSfxCalibration;}
let musicVolume=cap3dDefaultMusicVolume;
let sfxVolume=cap3dDefaultSfxVolume;
// A saved choice wins over the default, so someone who turns the music down
// does not have it turned back up on their next visit.
if(typeof prefsSaved.music==="number"&&prefsSaved.music>=0&&prefsSaved.music<=1)musicVolume=prefsSaved.music;
if(typeof prefsSaved.sfx==="number"&&prefsSaved.sfx>=0&&prefsSaved.sfx<=1)sfxVolume=prefsSaved.sfx;
function ensureAudio(){
  if(!soundEnabled)return null;
  try{
    if(!audioCtx)audioCtx=new (window.AudioContext||window.webkitAudioContext)();
    if(audioCtx.state==="suspended")audioCtx.resume().catch(()=>{});
    return audioCtx;
  }catch(e){return null;}
}
function ensureMusic(){
  if(!musicEl)musicEl=document.getElementById("capitalMusic");
  if(musicEl){musicEl.loop=true;musicEl.volume=musicGain();}
  return musicEl;
}
function startMusic(){
  if(!soundEnabled)return;
  const m=ensureMusic();if(!m)return;
  m.volume=musicGain();
  const promise=m.play();
  if(promise&&typeof promise.then==="function"){
    promise.then(function(){
      // Only now is autoplay genuinely unlocked for this page.
      musicAutoplayUnlocked=true;
      armMusicUnlock();
    }).catch(function(){
      // Blocked until a gesture. Keep a listener armed so the theme starts on
      // the player's first interaction instead of never.
      armMusicUnlock();
    });
  }
}
/* Browsers refuse to start audio before a user gesture, so "play music in the
   menu automatically" cannot be done by calling play() on load alone. The
   theme is attempted immediately, and the first pointer, key or touch anywhere
   starts it for real. The listeners detach themselves once the music is
   actually running, so this is not a permanent handler.

   Previously this was a one-shot pointerdown listener registered at the very
   end of the file. It worked only if the first click landed somewhere that
   did not stop propagation, and it never covered keyboard or touch, so on
   some machines the menu stayed silent for good. */
let musicAutoplayUnlocked=false,musicUnlockArmed=false;
function musicStartFromGesture(){
  const m=ensureMusic();
  if(m&&!m.paused){musicAutoplayUnlocked=true;armMusicUnlock();return;}
  ensureAudio();
  startMusic();
}
function armMusicUnlock(){
  if(musicUnlockArmed||musicAutoplayUnlocked)return;
  if(!soundEnabled||musicVolume<=0)return;
  musicUnlockArmed=true;
  const opts={passive:true};
  const off=function(){
    document.removeEventListener("pointerdown",off,true);
    document.removeEventListener("keydown",off,true);
    document.removeEventListener("touchend",off,true);
    document.removeEventListener("click",off,true);
    musicUnlockArmed=false;
    musicStartFromGesture();
  };
  // capture:true so a control that stops propagation cannot swallow it.
  document.addEventListener("pointerdown",off,true);
  document.addEventListener("keydown",off,true);
  document.addEventListener("touchend",off,true);
  document.addEventListener("click",off,true);
}
function stopMusic(){
  /* Intentionally persistent: music continues across menu, setup, game and result screens. */
}
let diceSfxEl=null,stepSfxEl=null;
function ensureDiceSfx(){if(!diceSfxEl)diceSfxEl=document.getElementById("capitalDiceSfx");return diceSfxEl;}
function ensureStepSfx(){if(!stepSfxEl)stepSfxEl=document.getElementById("capitalStepSfx");return stepSfxEl;}
/* Playing short effects.
   These used to be played through a freshly cloned <audio> element every time,
   which asks the browser's media pipeline to start a playback for each sound.
   Start-up is then at the mercy of that pipeline rather than on the audio
   clock, so an effect can visibly arrive after the thing that caused it - the
   "sounds lag" report. Eleven of the thirteen effects are under half a second
   and the shortest is 0.12s, so for most of them the latency is a large
   fraction of the sound itself.

   Each file is now fetched once and decoded to an AudioBuffer, then replayed
   with a BufferSource started straight on the AudioContext clock. The media
   element path stays as a fallback, because decodeAudioData needs a user
   gesture in some browsers and refusing to make a sound there would be worse
   than a slightly late one. */
const decodedAudioCache=new Map();
const externalSfxCache=new Map();
const externalSfxRecent=new Map();
// Throttling: a turn can ask for the same sound several times in a few hundred
// milliseconds. Four copies of one effect is not four times the information,
// it is a wall of noise for the limiter to fight.
const EXTERNAL_SFX_MIN_GAP_MS=45;
function playExternalSfxFallback(file,volume){
  try{
    let base=externalSfxCache.get(file);
    if(!base){base=new Audio("audio/"+file);base.preload="auto";externalSfxCache.set(file,base);externalSfxTrimCaches();}
    const el=base.cloneNode(true);el.volume=Math.max(0,Math.min(1,volume*sfxGain()));el.currentTime=0;
    const pr=el.play();if(pr&&pr.catch)pr.catch(()=>{});
  }catch(e){}
}
function playDecodedSfx(file,buffer,volume){
  const ctx=ensureAudio();
  if(!ctx)return false;
  const bus=sfxBus();
  if(!bus)return false;
  const src=ctx.createBufferSource(),gain=ctx.createGain();
  src.buffer=buffer;
  gain.gain.setValueAtTime(Math.max(.0001,volume*sfxGain()),ctx.currentTime);
  src.connect(gain);gain.connect(bus);
  src.start();
  // Release the graph when the sound ends, for the same reason tone() and
  // metal() do: a node left connected stays in the audio graph forever.
  src.onended=()=>{try{src.disconnect();gain.disconnect();}catch(_){}};
  return true;
}
/* The effect list is fixed, so both caches are small in practice. They are
   still bounded: a room code or a saved file name reaching this code would
   otherwise be able to grow them without limit. */
function externalSfxTrimCaches(){
  if(externalSfxCache.size>32){const first=externalSfxCache.keys().next();if(!first.done)externalSfxCache.delete(first.value);}
  if(externalSfxRecent.size>32){const first=externalSfxRecent.keys().next();if(!first.done)externalSfxRecent.delete(first.value);}
}
function loadDecodedSfx(file,volume){
  const ctx=ensureAudio();
  if(!ctx)return false;
  let entry=decodedAudioCache.get(file);
  if(entry==="failed")return false;
  if(entry)return volume>0?playDecodedSfx(file,entry,volume):true;
  // Reserve the slot so overlapping calls do not start several fetches for the
  // same file before the first one resolves.
  decodedAudioCache.set(file,null);
  fetch("audio/"+file)
    .then(r=>r.ok?r.arrayBuffer():Promise.reject(new Error("http "+r.status)))
    .then(buf=>ctx.decodeAudioData(buf))
    .then(decoded=>{
      decodedAudioCache.set(file,decoded);
      // volume 0 means "warm the cache without playing": the sound was already
      // made through the media element on this call.
      if(volume>0)playDecodedSfx(file,decoded,volume);
    })
    .catch(()=>{
      decodedAudioCache.set(file,"failed");
      // A decode that never succeeds leaves the media element as the only route.
      // It is not a lost sound, just the slower one, so there is nothing to do
      // here beyond remembering it.
    });
  return true;
}
/* Effects must make a sound on the very first call, and the dice roll is the
   one that must never be silent.

   Two things used to conspire against that. The primary path is asynchronous:
   it fetches the file, decodes it, and only then starts a source. The first
   time any file is played that is a network round trip plus a decode, which is
   far longer than the roll animation that triggers it, so the first roll was
   silent and the sound arrived late or never.

   And dice-roll.wav is not a WAV file at all - it is MPEG audio wearing a .wav
   extension. Browsers sniff the container so it plays, but any path that
   trusts the extension does not, which is a trap worth not standing on.

   So the media element handles the first play of each file, immediately, from
   its own preloaded copy, and the decoded-buffer path takes over from the
   second play onwards, once the buffer exists. Both routes reach the same
   limiter. */
const externalSfxPrimed=new Set();
function playExternalSfx(file,volume=.72){
  if(!soundEnabled||gamePaused)return;
  const now=Date.now();
  const last=externalSfxRecent.get(file)||0;
  if(now-last<EXTERNAL_SFX_MIN_GAP_MS)return;
  externalSfxRecent.set(file,now);
  externalSfxTrimCaches();
  // Not yet decoded, or still decoding: play right now through the media
  // element and start the decode in the background for next time.
  if(!externalSfxPrimed.has(file)){
    externalSfxPrimed.add(file);
    playExternalSfxFallback(file,volume);
    try{loadDecodedSfx(file,0);}catch(_){}
    return;
  }
  // From here on the buffer route is the fast one. If it cannot play - a decode
  // that never succeeded, or no audio context - fall back rather than drop the
  // sound on the floor, which is how the dice roll went missing in the first
  // place.
  let played=false;
  try{played=loadDecodedSfx(file,volume)!==false;}catch(_){played=false;}
  if(!played)playExternalSfxFallback(file,volume);
}
function playDiceSfx(){playExternalSfx("dice-roll.wav",.82);}
function playStepSfx(){playExternalSfx("step-soft.wav",.58);}
function playPurchaseSfx(){playExternalSfx("purchase.wav",.78);}
function playTaxSfx(){playExternalSfx("tax.wav",.74);}
function playJailSfx(){playExternalSfx("jail.wav",.78);}
function playCardSfx(){playExternalSfx("card.wav",.68);}
function playBuildSfx(){playExternalSfx("build.wav",.70);}
function playTradeSfx(){playExternalSfx("trade.wav",.68);}
function playSellSfx(){playExternalSfx("sell.wav",.68);}
function playMortgageSfx(){playExternalSfx("mortgage.wav",.68);}
function playUnmortgageSfx(){playExternalSfx("unmortgage.wav",.68);}
function playBankruptSfx(){playExternalSfx("bankrupt.wav",.76);}
function playVictorySfx(){playExternalSfx("victory.wav",.82);}
function playDefeatSfx(){playExternalSfx("defeat.wav",.72);}

/* Every synthesised effect runs through one bus with a limiter on it.
   Effects overlap constantly, a roll can fire the GO bonus and a rent
   payment in the same moment, and without a bus the sum simply clips at
   0dBFS and turns into digital crackle. The compressor catches the peaks and
   leaves everything below them alone. */
let sfxBusNode=null;
function sfxBus(){
  const ctx=ensureAudio();
  if(!ctx)return null;
  if(!sfxBusNode){
    const comp=ctx.createDynamicsCompressor();
    // A limiter, not a leveller. The threshold sits above a normal effect so
    // ordinary sounds pass through untouched and only genuine overshoot,
    // music plus two effects landing together, gets caught. At -16dB with a
    // high ratio it would have squashed every single effect to the same
    // loudness and made them pump.
    comp.threshold.value=-5;comp.knee.value=6;comp.ratio.value=12;
    comp.attack.value=.002;comp.release.value=.25;
    const trim=ctx.createGain();trim.gain.value=1.15;
    comp.connect(trim);trim.connect(ctx.destination);
    sfxBusNode=comp;
  }
  return sfxBusNode;
}
function tone(freq,duration,type="sine",volume=.045,when=0){
  if(gamePaused)return;
  const ctx=ensureAudio(),bus=sfxBus();if(!ctx||!bus)return;
  const now=ctx.currentTime+when;
  const osc=ctx.createOscillator(),gain=ctx.createGain(),filter=ctx.createBiquadFilter();
  osc.type=type;osc.frequency.setValueAtTime(freq,now);
  if(type==="sawtooth"||type==="square"){filter.type="lowpass";filter.frequency.setValueAtTime(Math.min(5200,Math.max(500,freq*7)),now);osc.connect(filter);filter.connect(gain);}else osc.connect(gain);
  gain.gain.setValueAtTime(.0001,now);gain.gain.exponentialRampToValueAtTime(Math.max(.0001,volume*sfxGain()),now+.008);gain.gain.exponentialRampToValueAtTime(.0001,now+duration);
  gain.connect(bus);osc.start(now);osc.stop(now+duration+.025);
  // Release the graph when the sound is over. A node that stays connected to
  // the bus stays in the rendering graph forever, and the browser walks that
  // whole graph every 128 samples, so leaking one node per sound made the
  // game get steadily slower the longer it was played. This was the lag.
  osc.onended=()=>{try{osc.disconnect();gain.disconnect();if(filter)filter.disconnect();}catch(_){}};
}
/* A struck-metal partial stack. Three inharmonic partials are what makes a
   coin or a small bell read as metal rather than as a beep; a single sine is
   what made the old sounds thin. `drop` bends the pitch downwards over the
   tail, which is the difference between something being handed to you and
   something being taken away. */
function metal(when,freq,dur,vol,drop){
  const ctx=ensureAudio(),bus=sfxBus();
  if(!ctx||!bus)return;
  const partials=[[1,1],[2.76,.42],[5.4,.16]];
  partials.forEach(function(p,idx){
    const osc=ctx.createOscillator(),gain=ctx.createGain();
    osc.type="sine";
    osc.frequency.setValueAtTime(freq*p[0],when);
    if(drop>0)osc.frequency.exponentialRampToValueAtTime(freq*p[0]*(1-drop),when+dur*(idx?0.75:1));
    const tail=dur*(idx===0?1:0.72);
    const peak=Math.max(.0001,vol*p[1]*sfxGain());
    gain.gain.setValueAtTime(.0001,when);
    gain.gain.exponentialRampToValueAtTime(peak,when+.004);
    gain.gain.exponentialRampToValueAtTime(.0001,when+tail);
    osc.connect(gain);gain.connect(bus);
    osc.start(when);osc.stop(when+tail+.03);
    // See tone(): a connected node stays in the audio graph until it is
    // disconnected. One metal() sound is three of these.
    osc.onended=()=>{try{osc.disconnect();gain.disconnect();}catch(_){}};
  });
}
function noise(duration=.08,volume=.025,when=0){
  if(gamePaused)return;
  const ctx=ensureAudio(),bus=sfxBus();if(!ctx||!bus)return;
  const len=Math.max(1,Math.floor(ctx.sampleRate*duration)),buffer=ctx.createBuffer(1,len,ctx.sampleRate),data=buffer.getChannelData(0);
  for(let i=0;i<len;i++)data[i]=(Math.random()*2-1)*(1-i/len);
  const src=ctx.createBufferSource(),gain=ctx.createGain(),filter=ctx.createBiquadFilter();
  const now=ctx.currentTime+when;filter.type="highpass";filter.frequency.value=900;gain.gain.value=volume*sfxGain();
  // The gain node has to sit in the chain. It used to be created and given a
  // value, then left out of the signal path entirely: the step sounds played
  // at full volume and ignored both their own volume argument and the
  // player's effects volume setting.
  src.buffer=buffer;src.connect(filter);filter.connect(gain);gain.connect(bus);src.start(now);
  // Release the graph when done, same reason as tone() and metal().
  src.onended=()=>{try{src.disconnect();filter.disconnect();gain.disconnect();}catch(_){}};
}
const SFX={
  dice(){playDiceSfx();},
  step(){playStepSfx();},
  coin(){tone(660,.075,"sine",.044);tone(880,.09,"sine",.040,.07);tone(1175,.12,"sine",.034,.14);tone(1568,.16,"sine",.024,.23);},
  /* A double. Struck metal rather than a plain beep, so it belongs to the
     same family as rent and income and is recognisable over the theme.
     Ascending and bright, because a double is the one roll worth cheering:
     three rising strikes instead of one. */
  double(){
    const ctx=ensureAudio();if(!ctx)return;
    const t=ctx.currentTime;
    metal(t,880,.26,.30,0);
    metal(t+.055,1175,.28,.30,0);
    metal(t+.11,1568,.42,.34,0);
  },
  /* Second double in a row: the same shape, pushed up a tone and doubled in
     weight. Without this the warning is only a colour change in the panel. */
  doubleWarn(){
    const ctx=ensureAudio();if(!ctx)return;
    const t=ctx.currentTime;
    metal(t,1175,.24,.30,0);
    metal(t+.05,1568,.26,.30,0);
    metal(t+.10,1760,.5,.36,0);
    tone(140,.22,"sine",.20,0);
  },
  /* Paying rent. This used to be payment.wav layered on top of coin(), which
     is an ascending chime: the game played the "you gained money" sound while
     taking money away, so paying rent sounded like a reward and was buried
     under the music because it was a 0.22s blip.

     This is built instead of played. Three struck-metal partials bending
     downwards, so the pitch falls the way a dropped coin does, over a short
     low body hit for weight. Two strikes rather than one give it a rhythm you
     can hear, and it is loud enough to cut through the theme. */
  rentPay(){
    const ctx=ensureAudio();if(!ctx)return;
    const t=ctx.currentTime;
    // Levels calibrated against the measured loudness of the wav effects
    // (payment.wav peaked at 0.96, rms 0.40). A first attempt used the old
    // chimes' 0.05-ish figures and rendered at -39dBFS, which is silent in
    // practice; a payment you cannot hear is the bug this replaced.
    metal(t,1245,.36,.49,.17);
    metal(t+.052,935,.30,.39,.17);
    tone(168,.20,"sine",.31,0);
  },
  /* Money coming to you: the same metal, rising instead of falling, so the two
     are recognisably the same family and still read as opposite events. */
  income(){
    const ctx=ensureAudio();if(!ctx)return;
    const t=ctx.currentTime;
    metal(t,880,.30,.39,0);
    metal(t+.06,1320,.36,.44,0);
    tone(220,.16,"sine",.26,0);
  },
  penalty(){tone(150,.16,"sawtooth",.044);tone(105,.22,"sawtooth",.037,.08);tone(72,.28,"sine",.030,.17);},
  win(){playVictorySfx();},
  lose(){playDefeatSfx();},
  ui(){tone(520,.045,"sine",.020);},
  purchase(){playPurchaseSfx();},
  jail(){tone(220,.10,"sawtooth",.037);tone(165,.14,"sawtooth",.030,.10);},
  tax(){tone(260,.08,"sine",.027);tone(195,.13,"sine",.034,.08);},
  auction(){tone(330,.05,"square",.017);tone(440,.07,"sine",.024,.07);}
};
function updateMusicVolumeUI(){
  const range=document.getElementById("capitalMusicRange");
  const value=document.getElementById("musicVolumeValue");
  const sfxRange=document.getElementById("capitalSfxRange");
  const sfxValue=document.getElementById("sfxVolumeValue");
  if(range)range.value=String(Math.round(musicVolume*100));
  if(value)value.textContent=Math.round(musicVolume*100)+"%";
  if(sfxRange)sfxRange.value=String(Math.round(sfxVolume*100));
  if(sfxValue)sfxValue.textContent=Math.round(sfxVolume*100)+"%";
  document.querySelectorAll("#capitalMusicTicksLabels span").forEach((el,i)=>el.classList.toggle("active",i*10===Math.round(musicVolume*100)));
  if(musicEl)musicEl.volume=musicGain();
}
function setSfxVolume(value){
  const v=Math.max(0,Math.min(100,Math.round(Number(value)/10)*10));
  sfxVolume=v/100;updateMusicVolumeUI();savePrefs();
}
function setMusicVolume(value){
  const v=Math.max(0,Math.min(100,Math.round(Number(value)/10)*10));
  musicVolume=v/100;
  updateMusicVolumeUI();savePrefs();
  if(soundEnabled && musicVolume>0){ensureAudio();const m=ensureMusic();if(m && m.paused)startMusic();}
}
function toggleMusicSettings(force){
  const panel=document.getElementById("capitalMusicSettings");
  if(!panel)return;
  const open=typeof force==="boolean"?force:!panel.classList.contains("open");
  panel.classList.toggle("open",open);
  if(open)updateMusicVolumeUI();
}
function installMusicSettings(){
  const range=document.getElementById("capitalMusicRange"),close=document.getElementById("musicSettingsClose");
  if(range)range.oninput=()=>setMusicVolume(range.value);
  const sfxRange=document.getElementById("capitalSfxRange");if(sfxRange)sfxRange.oninput=()=>setSfxVolume(sfxRange.value);
  if(close)close.onclick=()=>toggleMusicSettings(false);
  document.addEventListener("pointerdown",e=>{const panel=document.getElementById("capitalMusicSettings"),button=document.getElementById("capitalMusicSettingsBtn");if(panel&&panel.classList.contains("open")&&!panel.contains(e.target)&&e.target!==button)toggleMusicSettings(false);},{passive:true});
  updateMusicVolumeUI();
}

function updateSoundButtons(){
  const menuMusic=document.getElementById("menuMusicBtn");
  if(menuMusic){
    menuMusic.textContent="🎵";
    menuMusic.setAttribute("aria-label","Music settings");
    menuMusic.title="Music settings";
  }
}
function installSoundButton(){
  /* Sound is controlled inside Music settings; no separate Sound button. */
  const menuMusic=document.getElementById("menuMusicBtn");
  if(menuMusic)menuMusic.onclick=()=>{ensureAudio();startMusic();toggleMusicSettings();};
  // The pause and music buttons share one group at the right of the top bar.
  let tools=document.getElementById("capitalTopbarTools");
  if(!tools){
    tools=document.createElement("div");tools.id="capitalTopbarTools";
    const parent=document.getElementById("turnBadge")?.parentElement;if(parent)parent.appendChild(tools);
  }
  let sb=document.getElementById("capitalSpeedBtn");
  if(!sb){
    sb=document.createElement("button");sb.id="capitalSpeedBtn";sb.className="btn no capital-speed-btn";sb.type="button";
    sb.onclick=()=>setGameSpeed(gameSpeed==="fast"?"normal":"fast");
    tools.appendChild(sb);
  }
  let pb=document.getElementById("capitalPauseBtn");
  if(!pb){
    pb=document.createElement("button");pb.id="capitalPauseBtn";pb.className="btn no capital-pause-btn";pb.type="button";
    pb.onclick=()=>toggleUserPause();
    tools.appendChild(pb);
  }
  let mb=document.getElementById("capitalMusicSettingsBtn");
  if(!mb){
    mb=document.createElement("button");mb.id="capitalMusicSettingsBtn";mb.className="btn no capital-music-open";mb.type="button";
    tools.appendChild(mb);
  }
  renderPauseUI();renderSpeedUI();
  mb.textContent="🎵";
  mb.setAttribute("aria-label","Music settings");
  mb.title="Music settings";
  mb.onclick=()=>{ensureAudio();startMusic();toggleMusicSettings();};
  updateSoundButtons();updateMusicVolumeUI();
}

window.capitalLang=lang;window.capitalT=T;window.tileLabel=tileLabel;window.playerLabel=playerLabel;window.cardLabel=cardLabel;
