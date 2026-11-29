"use strict";
/* Game setup screen: the starting-capital choices and the room-rules summary. The game state stays where it was (selectedCount,
   selectedStartingMoney, gameSettings); this file only draws it and forwards
   clicks to the existing setters. */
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
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",bind,{once:true});
  else bind();
})();
