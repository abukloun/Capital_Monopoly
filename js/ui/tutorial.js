"use strict";
/* ---------- Standalone beginner tutorial (learning only) ---------- */
let tutorialActive=false;
let tutorialStep=0;
let tutorialTarget=null;

const TUTORIAL_TEXT={
  1:{en:["Step 1 · Goal","Build your capital and property portfolio","Buy available properties, complete color groups, collect rent and avoid bankruptcy."]},
  2:{en:["Step 2 · Your turn","Roll and move","On your turn, roll two dice. Your token moves the rolled number of spaces and then the landed tile takes effect."]},
  3:{en:["Step 3 · Properties","Buy and complete groups","When you land on an available property, you can buy it. Completing a color group unlocks building."]},
  4:{en:["Step 4 · Cash and rent","Protect your capital","You collect money for passing GO and pay rent, taxes and other costs. If cash is low, you can mortgage property."]},
  5:{en:["Step 5 · Winning","Be the last active player","Players who cannot pay become bankrupt. The winner is the last player remaining in the game."]}
};

function tutorialClearFocus(){
  if(tutorialTarget?.classList)tutorialTarget.classList.remove("capital-tutorial-focus");
  tutorialTarget=null;
}
function tutorialStop(markDone=true){
  tutorialClearFocus();
  document.getElementById("capitalTutorial")?.remove();
  tutorialActive=false;tutorialStep=0;
}
function tutorialShow(step){
  if(!tutorialActive)return;
  tutorialClearFocus();
  tutorialStep=Math.max(1,Math.min(5,Number(step)||1));
  let root=document.getElementById("capitalTutorial");
  if(!root){root=document.createElement("div");root.id="capitalTutorial";document.body.appendChild(root);}
  const d=TUTORIAL_TEXT[tutorialStep][lang]||TUTORIAL_TEXT[tutorialStep].en;
  const isLast=tutorialStep===5;
  root.innerHTML=`<div class="tutorial-card" role="dialog" aria-modal="true" aria-live="polite">
    <div class="tutorial-step">${escapeHtml(d[0])}</div>
    <h3>${escapeHtml(d[1])}</h3>
    <p>${escapeHtml(d[2])}</p>
    <div style="display:flex;gap:7px;justify-content:center;margin-top:15px">${[1,2,3,4,5].map(n=>`<span style="width:8px;height:8px;border-radius:50%;background:${n===tutorialStep?'#f5cc62':'#40506a'};display:block"></span>`).join('')}</div>
    <div class="tutorial-actions">
      <button class="tutorial-skip" type="button" id="tutorialSkip">${"Close"}</button>
      <button class="tutorial-next" type="button" id="tutorialNext">${isLast?("Finish"):("Next")}</button>
    </div>
  </div>`;
  root.querySelector("#tutorialSkip").onclick=()=>tutorialStop(true);
  root.querySelector("#tutorialNext").onclick=()=>isLast?tutorialStop(true):tutorialShow(tutorialStep+1);
}
function tutorialStart(force=false){
  tutorialActive=true;tutorialStep=1;tutorialShow(1);
}
window.startTutorial=()=>tutorialStart(true);
function tutorialLanguageRefresh(){if(tutorialActive)tutorialShow(tutorialStep||1);}
// Gameplay never drives the tutorial. Tutorial is information-only.
function tutorialAfterRoll(){}
function tutorialAfterBuy(){}
function tutorialAfterNextTurn(){}
