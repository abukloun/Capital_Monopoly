"use strict";
/* Game setup screen: who is at the table, the starting-capital choices and the
   room-rules summary. The game state stays where it was (selectedCount,
   selectedStartingMoney, gameSettings); this file only draws it and forwards
   clicks to the existing setters. */
function renderSetupExtras(){
  const seats=document.getElementById("setupSeats");
  if(seats){
    const nick=(document.getElementById("nickInput")?.value||"Player").trim()||"Player";
    const n=Math.max(2,Math.min(8,Number(selectedCount)||4));
    const rows=[`<li class="setup-seat is-you" style="--seat:${PLAYER_COLORS[0]}"><i></i><span><b>${escapeHtml(nick)}</b><small>You</small></span></li>`];
    for(let i=1;i<n;i++){
      const p=BOT_PERSONALITIES[personalityForBot(i)]||{en:BOT_NAMES_EN[i-1]};
      const [name,role]=String(p.en).split(" · ");
      rows.push(`<li class="setup-seat" style="--seat:${PLAYER_COLORS[i]}"><i></i><span><b>${escapeHtml(name)}</b><small>${escapeHtml(role||"Bot")}</small></span></li>`);
    }
    seats.innerHTML=rows.join("");
  }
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
    document.getElementById("nickInput")?.addEventListener("input",renderSetupExtras);
    renderSetupExtras();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bind,{once:true});
  else bind();
})();
