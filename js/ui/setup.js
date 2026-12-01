"use strict";
/* Game setup screen: the starting-capital choices and the room-rules summary. The game state stays where it was (selectedCount,
   selectedStartingMoney, gameSettings); this file only draws it and forwards
   clicks to the existing setters. */
/* Token colour picker: a small card that opens from the player's own token
   (setup screen and multiplayer lobby). Colours another player holds are
   shown but cannot be picked. Closes on a pick, Escape or a click outside. */
let capColorPop=null;
function capCloseColorPicker(returnFocus=false){
  if(!capColorPop)return;
  const {pop,anchor,off}=capColorPop;capColorPop=null;
  off();anchor.setAttribute("aria-expanded","false");
  pop.classList.add("is-closing");setTimeout(()=>pop.remove(),140);
  if(returnFocus&&anchor.isConnected)anchor.focus();
}
function capOpenColorPicker(anchor,{current,taken,onPick}){
  if(capColorPop&&capColorPop.anchor===anchor){capCloseColorPicker(true);return;}
  capCloseColorPicker();
  const busy=taken||new Set();
  const pop=document.createElement("div");
  pop.className="cap-color-pop";pop.setAttribute("role","dialog");pop.setAttribute("aria-label","Token colour");
  pop.innerHTML=`<div class="cap-color-pop-head"><span class="cap-token" style="--pc:${current}"></span><div><strong>Your token</strong><small>Pick a colour for your piece</small></div></div>
<div class="cap-color-grid" role="radiogroup" aria-label="Colours">${PLAYER_COLORS.map(c=>{const on=c===current,off=busy.has(c)&&!on;return `<button type="button" class="cap-color${on?" sel":""}" data-color="${c}" role="radio" aria-checked="${on}" aria-label="Colour ${c}${off?", taken":""}" ${off?"disabled":""}><span class="cap-token" style="--pc:${c}"></span>${off?'<i class="cap-color-taken" aria-hidden="true"></i>':""}</button>`;}).join("")}</div>`;
  document.body.appendChild(pop);
  // Below the token when there is room, above it otherwise; kept on screen.
  const r=anchor.getBoundingClientRect(),w=pop.offsetWidth,h=pop.offsetHeight,pad=12;
  const below=r.bottom+10+h<=innerHeight-pad;
  pop.style.left=Math.max(pad,Math.min(innerWidth-w-pad,r.left+r.width/2-28))+"px";
  pop.style.top=(below?r.bottom+10:Math.max(pad,r.top-10-h))+"px";
  pop.style.setProperty("--ox",Math.max(14,Math.min(w-14,r.left+r.width/2-parseFloat(pop.style.left)))+"px");
  pop.classList.toggle("is-above",!below);
  const head=pop.querySelector(".cap-color-pop-head .cap-token");
  pop.querySelectorAll(".cap-color").forEach(b=>{
    b.addEventListener("mouseenter",()=>head.style.setProperty("--pc",b.dataset.color));
    b.addEventListener("focus",()=>head.style.setProperty("--pc",b.dataset.color));
    b.addEventListener("click",()=>{if(b.disabled)return;capCloseColorPicker(true);onPick(b.dataset.color);});
  });
  pop.addEventListener("mouseleave",()=>head.style.setProperty("--pc",current));
  const outside=e=>{if(!pop.contains(e.target)&&!anchor.contains(e.target))capCloseColorPicker();};
  const keys=e=>{
    if(e.key==="Escape"){e.preventDefault();capCloseColorPicker(true);return;}
    const list=[...pop.querySelectorAll(".cap-color:not(:disabled)")],i=list.indexOf(document.activeElement);
    const step={ArrowRight:1,ArrowDown:4,ArrowLeft:-1,ArrowUp:-4}[e.key];
    if(step&&i>=0){e.preventDefault();list[(i+step+list.length)%list.length].focus();}
  };
  const away=()=>capCloseColorPicker();
  document.addEventListener("pointerdown",outside,true);document.addEventListener("keydown",keys,true);
  addEventListener("resize",away);addEventListener("scroll",away,true);
  capColorPop={pop,anchor,off(){document.removeEventListener("pointerdown",outside,true);document.removeEventListener("keydown",keys,true);removeEventListener("resize",away);removeEventListener("scroll",away,true);}};
  anchor.setAttribute("aria-expanded","true");
  (pop.querySelector(".cap-color.sel")||pop.querySelector(".cap-color:not(:disabled)"))?.focus({preventScroll:true});
}
function renderSetupColors(){
  const btn=document.getElementById("setupAvatar");if(!btn)return;
  btn.querySelector(".cap-token")?.style.setProperty("--pc",profileColor());
}
function renderSetupExtras(){
  const cash=Number(selectedStartingMoney)||1500;
  document.querySelectorAll("#setupCash .setup-cash-btn").forEach(b=>{
    const on=Number(b.dataset.cash)===cash;b.classList.toggle("sel",on);b.setAttribute("aria-checked",String(on));
  });
  document.querySelectorAll("#countRow .count-btn").forEach(b=>b.setAttribute("aria-checked",String(b.classList.contains("sel"))));
  const rules=document.getElementById("setupRulesSummary");
  // Starting cash is chosen just above, so the summary leaves it out.
  if(rules)rules.textContent=gameSettingsSummary({...gameSettings,startingCash:GAME_SETTINGS_DEFAULTS.startingCash});
}
(function(){
  function bind(){
    document.querySelectorAll("#setupCash .setup-cash-btn").forEach(b=>b.addEventListener("click",()=>{
      setStartingMoney(b.dataset.cash);
      // The room rules carry the same figure; keep them in step.
      if(gameSettings.startingCash!==selectedStartingMoney)applyGameSettings({...gameSettings,startingCash:selectedStartingMoney});
      renderSetupExtras();
    }));
    renderSetupExtras();
    renderSetupColors();
    document.getElementById("setupAvatar")?.addEventListener("click",e=>{
      capOpenColorPicker(e.currentTarget,{current:profileColor(),onPick:c=>{profileSet({color:c});renderSetupColors();}});
    });
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bind,{once:true});
  else bind();
})();
