"use strict";

function setLanguage(){lang="en";window.capitalLang=lang;applyLanguage();}
function applyLanguage(){
  try{profileRenderResume();}catch(_){}
  document.documentElement.lang=lang;document.title="Capital";
  const set=(sel,val)=>{const e=document.querySelector(sel);if(e)e.textContent=val;};
  set("#menuScreen .menu-sub",T("menuSub"));set("#btnPlay",T("play"));set("#btnHow",T("how"));set("#btnTutorial",T("tutorial"));
  set("#btnMultiplayer",T("multiplayer"));set("#btnJoin",T("join"));
  set("#setupScreen .menu-title",T("setup"));set('#setupScreen label[for="nickInput"]',T("nickname"));set("#countLabel",T("players"));set("#startingMoneyLabel",T("startingMoney"));const sm=document.getElementById("startingMoneySelect");if(sm){sm.setAttribute("aria-label",T("startingMoney"));sm.value=String(selectedStartingMoney);}
  set("#btnStart",T("start"));set("#btnBack",T("back"));set("#rollBtn",T("roll"));set("#quickLog",T("welcome"));set("#gameWrap .topbar p","BUILD YOUR EMPIRE");
  const hs=document.querySelectorAll("#gameWrap .panel h3");if(hs[0])hs[0].textContent=T("playersTitle");if(hs[1])hs[1].textContent=T("logTitle");if(hs[2])hs[2].textContent=T("actions");
  const tb=document.getElementById("tradeBtn");if(tb){tb.textContent=T("tradeBtn");tb.dataset.tooltip=mp.active?("Trade cash and properties with another player."):("Trade cash and properties with bots.");}
      set("#devTitle",T("devTitle"));set("#devSub",T("devSub"));set("#devPlayerLabel",T("devPlayer"));set("#devAmountLabel",T("devAmount"));
  set("#devAdd",T("devAdd"));set("#devSubtract",T("devSubMoney"));set("#dev10k",T("dev10k"));set("#devZero",T("devZero"));set("#devWin",T("devWin"));set("#devLose",T("devLose"));set("#devProps",T("devProps"));set("#devDiceLabel",T("devDiceLabel"));set("#devDice",T("devApply"));
  const dc=document.getElementById("devClose");if(dc)dc.setAttribute("aria-label",T("devClose"));
  const mst=document.getElementById("musicSettingsTitle");if(mst)mst.textContent=T("musicSettings");
  const mvl=document.getElementById("musicVolumeLabel");if(mvl)mvl.textContent="Music";
  const svl=document.getElementById("sfxVolumeLabel");if(svl)svl.textContent="Effects";
  const msh=document.getElementById("musicSettingsHint");if(msh)msh.textContent=T("musicHint");
  const msc=document.getElementById("musicSettingsClose");if(msc)msc.setAttribute("aria-label",T("close"));
  const msb=document.getElementById("capitalMusicSettingsBtn");if(msb){msb.textContent="🎵";msb.setAttribute("aria-label","Music settings");msb.title="Music settings";}
  renderBoardText();renderVacationPot();renderDice();renderPlayers();updateBadge();updateSoundButtons();updateMusicVolumeUI();tutorialLanguageRefresh();renderPauseUI();updateContinueButton();renderSpeedUI();
  try{syncActionPanel();setBoardView(boardView);}catch(_){}
  const diceStage=document.getElementById("diceStage");if(diceStage)diceStage.setAttribute("aria-label",T("diceLabel"));
}

window.setCapitalLanguage=setLanguage;

function gridPos(i){
  if(i===0)return{r:1,c:1};if(i<=9)return{r:1,c:i+1};if(i===10)return{r:1,c:11};if(i<=19)return{r:i-9,c:11};
  if(i===20)return{r:11,c:11};if(i<=29)return{r:11,c:31-i};if(i===30)return{r:11,c:1};return{r:41-i,c:1};
}
function cornerLabel(t){
  if(t.type==="go")return `<div class="corner-label corner-go"><strong>${T("go")}</strong></div>`;
  if(t.type==="jail")return `<div class="corner-label"><strong aria-hidden="true">${boardIconSvg("jail")}</strong><span>${T("jail")}</span></div>`;
  if(t.type==="vacation")return `<div class="corner-label corner-vacation"><strong aria-hidden="true">${boardIconSvg("palm")}</strong><span>Vacation</span><small class="vacation-pot-badge" hidden></small></div>`;
  if(t.type==="gotojail")return `<div class="corner-label corner-gotojail"><strong aria-hidden="true">${boardIconSvg("jail")}</strong><span>${"Go to Jail"}</span></div>`;
  return `<div class="corner-label"><strong>${escapeHtml(tileLabel(t))}</strong></div>`;
}
function renderVacationPot(){
  const badge=document.querySelector("#tile-20 .vacation-pot-badge");
  if(!badge)return;
  const active=!!gameSettings.freeParkingPot;
  badge.hidden=!active;
  badge.textContent=active?`$${Math.round(freeParkingPotAmount).toLocaleString()} on hold`:"";
  const tile=document.getElementById("tile-20");
  if(tile)tile.title=active?`Vacation · $${Math.round(freeParkingPotAmount).toLocaleString()} on hold`:tileLabel(TILES[20]);
}
function addVacationCash(amount){
  const contribution=Math.max(0,Math.floor(Number(amount)||0));
  if(!gameSettings.freeParkingPot||!contribution)return 0;
  freeParkingPotAmount+=contribution;
  renderVacationPot();
  return contribution;
}
function buildBoard(){
  if(!boardEl)return;
  boardEl.querySelectorAll(":scope > .tile").forEach(e=>e.remove());
  TILES.forEach(t=>{
    const pos=gridPos(t.id),div=document.createElement("div");
    const isCorner=(pos.r===1||pos.r===11)&&(pos.c===1||pos.c===11);
    const isTop=pos.r===1&&!isCorner, isBottom=pos.r===11&&!isCorner, isLeft=pos.c===1&&!isCorner, isRight=pos.c===11&&!isCorner;
    div.className="tile tile-type-"+t.type+(isCorner?" corner":"")+(isTop?" tile-top":"")+(isBottom?" tile-bottom":"")+(isLeft?" tile-left":"")+(isRight?" tile-right":"")+(t.type==="prop"?" property":"")+"";
    div.dataset.idx=t.id;div.id="tile-"+t.id;div.style.gridRowStart=pos.r;div.style.gridColumnStart=pos.c;
    if(t.type==="prop")div.style.setProperty("--group-color",GROUP_COLORS[t.group]);
    div.title=tileLabel(t);
    if(t.type==="prop")div.innerHTML=`<div class="stripe" style="background:${GROUP_COLORS[t.group]}"></div><div class="name">${escapeHtml(boardTileLabel(t))}</div><div class="price">$${t.price}</div>`;
    else if(["station","util","tax","chance","chest"].includes(t.type))div.innerHTML=`<div class="tile-icon tile-icon-${tileIconKey(t)}">${boardIconSvg(tileIconKey(t))}</div><div class="name">${t.type==="chance"?T("chance"):t.type==="chest"?T("chestShort"):escapeHtml(boardTileLabel(t))}</div>${t.type==="chance"||t.type==="chest"?"":`<div class="price">$${t.type==="tax"?t.amount:t.price}</div>`}`;
    else div.innerHTML=cornerLabel(t);
    if(isLeft||isRight)div.innerHTML=`<div class="tile-side-content">${div.innerHTML}</div>`;
    const flag=cityFlag(t.id);if(flag)div.insertAdjacentHTML("beforeend",`<span class="city-flag" aria-label="${flag}" title="${escapeHtml(tileLabel(t))}">${flag}</span>`);
    const tok=document.createElement("div");tok.className="tokens";tok.id="tok-"+t.id;div.appendChild(tok);
    // The jail corner has a cell over its drawn bars: prisoners stand there, visitors on the tile itself.
    if(t.type==="jail")div.insertAdjacentHTML("beforeend",`<div class="jail-cell"><div class="tokens jail-tokens" id="tok-jail"></div></div>`);
    if(["prop","station","util"].includes(t.type)){div.style.cursor="pointer";div.addEventListener("click",()=>openPropertyModal(t.id));}
    boardEl.appendChild(div);
  });
  renderVacationPot();
  boardEl.appendChild(centerEl);bindHover();renderTokens();
  if(boardView==="3d"){try{const slot=document.getElementById("cap3dControls");if(slot&&gameWrap&&gameWrap.style.display!=="none"){slot.appendChild(centerEl);cap3dApplyVisibility();}}catch(_){}}
}
function renderBoardText(){
  TILES.forEach(t=>{const el=document.getElementById("tile-"+t.id);if(!el)return;const n=el.querySelector(".name"),p=el.querySelector(".price");
    if(t.type==="prop"){if(n)n.textContent=boardTileLabel(t);if(p)p.textContent="$"+t.price;}
    else if(t.type==="station"||t.type==="util"||t.type==="tax"){if(n)n.textContent=boardTileLabel(t);if(p)p.textContent=t.type==="tax"?"$"+t.amount:"$"+t.price;}
    else if(t.type==="chance"){if(n)n.textContent=T("chance");}
    else if(t.type==="chest"){if(n)n.textContent=T("chestShort");}
    else{const c=el.querySelector(".corner-label");if(c)c.outerHTML=cornerLabel(t);}
    el.title=tileLabel(t);
  });
}

const DIE_FACE_VALUES={front:1,back:6,right:3,left:4,top:2,bottom:5};
function makeDieFace(value){
  const v=Math.max(1,Math.min(6,Number(value)||1));
  const face=document.createElement("div");
  face.className="die-pips";
  const on=DICE_FACES[Math.max(1,Math.min(6,Number(value)||1))]||DICE_FACES[1];
  for(let i=0;i<9;i++){const pip=document.createElement("span");pip.className="die-pip"+(on.includes(i)?" on":"");face.appendChild(pip);}
  return face;
}
function setDie(el,n){
  if(!el)return;
  const value=Math.max(1,Math.min(6,Number(n)||1));
  el.dataset.value=String(value);
  el.replaceChildren(makeDieFace(value));
  // Portrait mode turns off the flat container styling: the rendered die
  // already carries its own body, bevel and contact shadow.
  el.classList.toggle("die3d-mode",!!el.querySelector(".die3d-img"));
  el.setAttribute("aria-label",`${T("dieLabel")}: ${value}`);
}
function renderDice(syncLive=true){
  setDie(document.getElementById("d1"),lastDice[0]);
  setDie(document.getElementById("d2"),lastDice[1]);
  if(syncLive&&!cap2dRenderLiveDice(lastDice[0],lastDice[1]))cap2dLoadLiveDice().then(()=>cap2dRenderLiveDice(lastDice[0],lastDice[1]));
}

function renderTokens(){
  boardVisualDirty=true;
  if(boardEl){
    const activeMoving=(movingPieceEl&&movingPieceEl.isConnected&&movingPlayerId!=null)?movingPieceEl:null;
    boardEl.querySelectorAll(".moving-piece").forEach(el=>{if(el!==activeMoving)el.remove();});
    if(!activeMoving){
      movingPieceEl=null;
      movingPlayerId=null;
      mpRemoteMovement=null;
      mpAuthoritativeMovement=null;
    }
  }
  TILES.forEach(t=>{const e=document.getElementById("tok-"+t.id);if(e)e.innerHTML="";});
  const jailCell=document.getElementById("tok-jail");if(jailCell)jailCell.innerHTML="";
  const occupied=new Map();
  players.filter(p=>p&&!p.bankrupt).forEach(p=>{
    if(movingPlayerId!=null && String(p.id)===String(movingPlayerId))return;
    const jailed=p.inJail&&TILES[p.pos]?.type==="jail"&&jailCell;
    const e=jailed?jailCell:document.getElementById("tok-"+p.pos);
    if(!e)return;
    const slot=jailed?"jail":p.pos;
    const index=occupied.get(slot)||0;
    occupied.set(slot,index+1);
    const d=document.createElement("div");
    d.className="player-piece"+(players[turn]===p&&state!==STATES.GAME_OVER?" is-turn":"");
    d.dataset.playerId=p.id;
    d.dataset.index=String(index);
    d.style.setProperty("--piece-color",p.color);
    d.setAttribute("aria-label",playerLabel(p));
    d.title=playerLabel(p);
    d.innerHTML=`<span class="piece-shadow"></span><span class="piece-base"></span><span class="piece-body"><span class="piece-tie"></span></span><span class="piece-head"><span class="piece-eye left"></span><span class="piece-eye right"></span></span>`;
    e.appendChild(d);
  });
  TILES.forEach(t=>{
    if(!["prop","station","util"].includes(t.type))return;const el=document.getElementById("tile-"+t.id);if(!el)return;
    const ownerP=t.owner!=null&&players[t.owner]&&!players[t.owner].bankrupt?players[t.owner]:null;
    let dot=el.querySelector(".owner-dot");if(ownerP){if(!dot){dot=document.createElement("div");dot.className="owner-dot";el.appendChild(dot);}dot.style.background=ownerP.color;}else if(dot)dot.remove();
    // Owned tiles carry the owner's color along their edge.
    el.classList.toggle("is-owned",!!ownerP);
    if(ownerP)el.style.setProperty("--owner-color",ownerP.color);else el.style.removeProperty("--owner-color");
    // Houses (green) and hotels (red) sit on the color stripe, like on a real board.
    let bld=el.querySelector(".capital-buildings");
    const level=t.type==="prop"?(t.hotel?5:Math.min(4,t.houses||0)):0;
    if(level){
      if(!bld){bld=document.createElement("div");bld.className="capital-buildings";el.appendChild(bld);}
      if(bld.dataset.level!==String(level)){bld.dataset.level=String(level);bld.innerHTML=level===5?`<i class="hotel"></i>`:`<i class="house"></i>`.repeat(level);}
      bld.setAttribute("aria-label",level===5?("Hotel"):`${level} ${(level===1?"house":"houses")}`);
    }else if(bld)bld.remove();
    el.querySelector(".build-badge")?.remove();
    el.style.opacity=t.mortgaged?.55:1;el.classList.toggle("mortgaged",!!t.mortgaged);el.dataset.mortgaged=t.mortgaged?"true":"false";
  });
}

function showMoneyDelta(p,delta,row){
  if(!delta||!row)return;const el=document.createElement("div");el.className="capital-money-pop "+(delta>0?"positive":"negative");el.textContent=(delta>0?"+":"-")+"$"+Math.abs(Math.round(delta));row.appendChild(el);
  const born=performance.now(),localRun=runId;const cleanup=ts=>{if(!el.isConnected)return;if(!validRun(localRun)||ts-born>1050){el.remove();return;}scheduleFrame(cleanup);};scheduleFrame(cleanup);
}
function propertyGroupLabel(t){
  if(!t)return "Property";
  if(t.type==="station")return "Airport";
  if(t.type==="util")return "Utility";
  const groups={
    brown:"Brown",
    lblue:"Light Blue",
    pink:"Pink",
    orange:"Orange",
    red:"Red",
    yellow:"Yellow",
    green:"Green",
    blue:"Dark Blue"
  };
  return groups[t.group]||t.group|| ("Property");
}
function propertyStatusLabel(t){
  if(t?.mortgaged)return "Mortgaged";
  return "Active";
}
function propertyTooltipHtml(t){
  const purchase=t?.price||0;
  const rent=t?.rent||0;
  const houses=t?.type==="prop"?(t.houses||0):0;
  const hotel=t?.type==="prop"&&!!t.hotel;
  const buildings=hotel
    ? ("Hotel")
    : houses>0
      ? `${houses} ${(houses===1?"house":"houses")}`
      : ("None");
  const kind=t?.type==="station"?("Airport")
    :t?.type==="util"?("Utility")
    :("Property");
  const rentValue=t?.type==="prop"?`$${rent}`:(t?.type==="station"||t?.type==="util"?`$${rent||0}`:"—");
  return `
    <div class="tt-top">
      <div class="tt-color" style="background:${GROUP_UI[t?.group]||"#8d9aad"}"></div>
      <div class="tt-name">${escapeHtml(tileLabel(t))}
        <div class="tt-kind">${escapeHtml(propertyGroupLabel(t))} · ${kind}</div>
      </div>
      <div class="tt-price">$${purchase}</div>
    </div>
    <div class="tt-grid">
      <span>${"Purchase"}</span><span>$${purchase}</span>
      <span>${"Base rent"}</span><span>${rentValue}</span>
      <span>${"Buildings"}</span><span>${buildings}</span>
      <span>${"Status"}</span><span>${propertyStatusLabel(t)}</span>
    </div>
    ${t?.mortgaged?`<div class="tt-mortgage">${"This property is currently mortgaged."}</div>`:""}
  `;
}
function highlightInventoryProperty(t){
  const all=[...document.querySelectorAll("#gameWrap .board > .tile")];
  all.forEach(x=>x.classList.remove("cap-hover-main","cap-hover-group","cap-hover-dim"));
  const cell=document.getElementById("tile-"+t.id);
  if(!cell)return;
  cell.classList.add("cap-hover-main");
  all.forEach(x=>{
    const ct=TILES[Number(x.dataset.idx)];
    if(!ct||x===cell)return;
    if(t.type==="prop"&&ct.type==="prop"&&ct.group===t.group)x.classList.add("cap-hover-group");
    else if(["prop","station","util"].includes(ct.type))x.classList.add("cap-hover-dim");
  });
}
function highlightPlayerProperties(pid){
  inventoryHoverPlayerId=Number(pid);
  let first=true;
  document.querySelectorAll("#gameWrap .board > .tile").forEach(cell=>{
    cell.classList.remove("cap-hover-main","cap-hover-group","cap-hover-dim");
    const t=TILES[Number(cell.dataset.idx)];
    if(!t||!["prop","station","util"].includes(t.type))return;
    if(t.owner!=null&&Number(t.owner)===inventoryHoverPlayerId){
      cell.classList.add(first?"cap-hover-main":"cap-hover-group");
      first=false;
    }else cell.classList.add("cap-hover-dim");
  });
  if(cap3d.ready){
    TILES.forEach(t=>{
      const entry=cap3d.tiles.get(Number(t.id));if(!entry)return;
      const owned=["prop","station","util"].includes(t.type)&&t.owner!=null&&Number(t.owner)===inventoryHoverPlayerId;
      const hovered=cap3d.hoverEntry&&cap3d.hoverEntry.id===Number(t.id);
      try{entry.group.position.y=owned||hovered?0.05:0;entry.mesh.material[2].emissive.setHex(owned||hovered?0x22344f:0x000000);}catch(_){}
    });
  }
}
function attachInventoryChipTooltip(chip,t){
  chip.addEventListener("mouseenter",()=>highlightInventoryProperty(t));
  chip.addEventListener("mouseleave",clearHover);
  chip.addEventListener("focus",()=>highlightInventoryProperty(t));
  chip.addEventListener("blur",clearHover);
}
function ruCount(n,one,few,many){
  const v=Math.abs(Number(n))%100;
  const last=v%10;
  if(v>=11&&v<=14)return many;
  if(last===1)return one;
  if(last>=2&&last<=4)return few;
  return many;
}
function playerPropertySummary(p,props,houses,hotels){
  const parts=[`${props.length} ${props.length===1?"property":"properties"}`];
  if(houses)parts.push(`${houses} ${houses===1?"house":"houses"}`);
  if(hotels)parts.push(`${hotels} ${hotels===1?"hotel":"hotels"}`);
  return parts.join(" · ");
}
function renderPlayers(){
  boardVisualDirty=true;
  const box=document.getElementById("players");if(!box)return;
  /* One pass over the board instead of three filters per player. Eight players
     used to mean twenty-four walks of all 40 tiles on every single render. */
  const byOwner=new Map();
  for(const t of TILES){
    if(t.owner==null)continue;
    let e=byOwner.get(t.owner);
    if(!e){e={props:[],houses:0,hotels:0};byOwner.set(t.owner,e);}
    const type=t.type;
    if(type==="prop"||type==="station"||type==="util")e.props.push(t);
    if(type==="prop"){e.houses+=(t.houses||0);if(t.hotel)e.hotels++;}
  }
  const rows=[];
  const pendingDeltas=[];
  players.forEach((p,i)=>{
    if(!p)return;
    const old=previousMoney.get(p.id),delta=old===undefined?0:p.money-old;previousMoney.set(p.id,p.money);
    const own=byOwner.get(p.id)||{props:[],houses:0,hotels:0};
    const props=own.props,houses=own.houses,hotels=own.hotels;
    const isMe=mp.active?mpIsLocalPlayer(p):!!p.human;
    const rowCls="player-row"+(i===turn&&!p.bankrupt?" active":"")+(p.bankrupt?" bankrupt":"");
    /* What the row draws from, split so that the two halves can change apart.
       Money moves far more often than anything else, and rewriting the whole
       row for a number that occupies one div was the bulk of the cost. */
    const topSig=[rowCls,p.name,p.color,isMe?"1":"",p.inJail?"1":"",p.getOutCards||0,
                  Number(p.doubles)||0,props.length,houses,hotels,!p.human?personalityLabel(p):""].join("|");
    const invSig=props.map(t=>t.id+":"+(t.mortgaged?1:0)+":"+(t.hotel?5:(t.houses||0))).join(",");
    let c=playerPanelCache.get(p.id);
    if(!c){c={row:document.createElement("div"),top:null,money:null,inv:null,topSig:"",invSig:"~"};c.row.style.position="relative";playerPanelCache.set(p.id,c);}
    const row=c.row;
    if(c.topSig!==topSig){
      if(!c.top){c.top=document.createElement("div");c.top.className="pr-top";row.appendChild(c.top);}
      // Double streak indicator. The counter was tracked and synced to every
      // multiplayer client but never rendered, so a third double sent a player
      // to jail with nothing on screen warning it was coming.
      const tags=`${isMe?`<span class="pr-tag pr-you">${"You"}</span>`:""}${p.inJail?`<span class="pr-tag pr-jail" title="${"In Jail"}">🔒</span>`:""}${p.getOutCards?`<span class="pr-tag" title="${"Get Out of Jail Free"}">🎟×${p.getOutCards}</span>`:""}`;
      const streak=(Number(p.doubles)||0)>0&&!p.bankrupt
        ?`<span class="capital-streak${(Number(p.doubles)||0)>=2?" danger":""}" title="${"Double streak — a third double sends you to jail"}" aria-label="${Math.min(2,Number(p.doubles)||0)} of 2 doubles, a third sends you to jail">${[1,2].map(i=>`<i class="${(Number(p.doubles)||0)>=i?"on":""}"></i>`).join("")}<b>${Math.min(2,Number(p.doubles)||0)}/2</b></span>`
        :"";
      c.top.innerHTML=`<div class="player-mini-piece" style="--piece-color:${p.color}"><span class="mini-head"></span><span class="mini-body"></span></div><div class="pname"><div class="pr-name"><span class="pr-name-text">${escapeHtml(playerLabel(p))}</span>${tags}${streak}</div><div class="pr-sub">${!p.human?`<span class="capital-personality">${escapeHtml(personalityLabel(p))}</span>`:""}<span>${playerPropertySummary(p,props,houses,hotels)}</span></div></div><div class="pmoney"></div>`;
      c.money=c.top.querySelector(".pmoney");
      const miniPiece=c.top.querySelector(".player-mini-piece");
      miniPiece?.addEventListener("mouseenter",()=>highlightPlayerProperties(p.id));
      miniPiece?.addEventListener("mouseleave",clearHover);
      miniPiece?.addEventListener("focus",()=>highlightPlayerProperties(p.id));
      miniPiece?.addEventListener("blur",clearHover);
      row.className=rowCls;
      c.topSig=topSig;
    }
    // Money is one text write whether or not anything else moved.
    if(c.money){const txt=p.bankrupt?T("bankrupt"):"$"+Math.max(0,Math.floor(p.money)).toLocaleString("en-US");if(c.money.textContent!==txt)c.money.textContent=txt;}
    if(c.invSig!==invSig){
      if(props.length){
        if(!c.inv){c.inv=document.createElement("div");c.inv.className="capital-inventory";}
        else c.inv.innerHTML="";
        props.forEach(t=>{
          const chip=document.createElement("button");
          chip.type="button";
          chip.className="capital-prop-chip"+(t.mortgaged?" mortgaged":"")+(t.type==="prop"&&(t.hotel||t.houses>0)?" built":"");
          chip.style.background=GROUP_UI[t.group]||(t.type==="station"?"#8391a7":"#a58bd6");
          chip.dataset.tileId=t.id;
          chip.setAttribute("aria-label",tileLabel(t));
          attachInventoryChipTooltip(chip,t);
          // Clicking a chip opens that property (build, sell, mortgage…).
          chip.addEventListener("click",()=>{clearHover();openPropertyModal(t.id);});
          c.inv.appendChild(chip);
        });
        if(c.inv.parentNode!==row)row.appendChild(c.inv);
      }else if(c.inv){c.inv.remove();c.inv=null;}
      c.invSig=invSig;
    }
    paintRentIndicator(p.id);
    rows.push(row);
    if(delta)pendingDeltas.push([p,delta,row]);
  });
  // Rows for players who are gone (left, bankrupt and dropped, a new game).
  for(const [pid,c] of playerPanelCache){
    if(!players.some(p=>p&&p.id===pid)){c.row.remove();playerPanelCache.delete(pid);}
  }
  // Keep DOM order in step with players[] without rebuilding anything.
  let misordered=rows.length!==box.children.length;
  if(!misordered)for(let k=0;k<rows.length;k++){if(box.children[k]!==rows[k]){misordered=true;break;}}
  if(misordered)rows.forEach(r=>box.appendChild(r));
  /* Money pops only after the row is in the document. showMoneyDelta's first
     frame checks isConnected and stops dead on a detached row, so a brand new
     row would swallow its own "+". */
  for(const [p,delta,row] of pendingDeltas)showMoneyDelta(p,delta,row);
}
/* The rendered row for a player, for anything that needs to point at it. */
function playerRowEl(pid){const c=playerPanelCache.get(Number(pid));return c?c.row:null;}
function updateBadge(){
  // Self-heal a stale multiplayer modal flag. A previous snapshot/event can
  // be superseded while its DOM has already been cleared; leaving modalOpen
  // true would permanently disable Roll Dice even though nothing is visible.
  if(modalOpen&&modalRoot&&!modalRoot.querySelector(".modal-bg")&&modalKind!=="mpLobby"){
    modalOpen=false;
    if(modalKind!=="auction"&&modalKind!=="trade")modalKind=null;
  }
  const badge=document.getElementById("turnBadge"),p=currentPlayer();
  if(badge){
    if(state===STATES.GAME_OVER){badge.textContent=T("gameOver");badge.style.fontWeight="900";badge.style.letterSpacing=".02em";}
    else{badge.textContent=p?T("turn")+": "+playerLabel(p)+((mp.active?mpIsLocalPlayer(p):p.human)?T("yourTurn"):""):"—";badge.style.fontWeight="";badge.style.letterSpacing="";}
  }
  if(rollBtn&&endTurnBtn){
    // Keep the two action labels typographically identical after either
    // button is moved into the 3D HUD (where its inherited font can differ).
    const rollStyle=getComputedStyle(rollBtn);
    ["font-family","font-size","font-weight","font-style","font-stretch","font-variant","line-height","letter-spacing","text-transform","font-kerning","font-feature-settings"].forEach(prop=>endTurnBtn.style.setProperty(prop,rollStyle.getPropertyValue(prop),"important"));
  }
  const mine=!!p&&!p.bankrupt&&(mp.active?mpIsLocalPlayer(p):p.human);
  const waitingForEnd=mine&&state===STATES.TURN_END&&!modalOpen;
  if(rollBtn){rollBtn.style.display=mine&&state===STATES.TURN_END&&!modalOpen?"none":"";rollBtn.disabled=!p||state!==STATES.WAITING_FOR_ROLL||!mine||p.bankrupt||modalOpen;rollBtn.classList.toggle("capital-action-ready",!rollBtn.disabled);}
  if(endTurnBtn)endTurnBtn.style.display=waitingForEnd?"":"none";
  try{syncActionPanel();}catch(_){}
  updateTurnHint();
}
// One short line under the Roll button telling the local player what they can do right now.
function updateTurnHint(){
  const el=document.getElementById("turnHint");if(!el)return;
  const p=currentPlayer();
  const mine=!!p&&!p.bankrupt&&(mp.active?mpIsLocalPlayer(p):!!p.human);
  let tip="";
  if(mine&&state===STATES.WAITING_FOR_ROLL&&!modalOpen){
    const groups=[...new Set(TILES.filter(t=>t.type==="prop"&&t.owner===p.id&&(canBuildHouse(t)||canBuildHotel(t))&&p.money>=HOUSE_COST[t.group]).map(t=>t.group))];
    if(p.inJail)tip=`You're in Jail. Press Roll to roll for a double, pay $${jailFineAmount()} or use a card.`;
    else if(groups.length){
      const names=groups.map(g=>propertyGroupLabel(TILES.find(t=>t.group===g))).join(", ");
      tip=`You can build on ${escapeHtml(names)}. Click one of them to build.`;
    }
    // Keyboard tip only where there is a keyboard (not on touch screens).
    else if(!window.matchMedia?.("(hover: none)").matches)tip="Press <kbd>Space</kbd> to roll";
  }
  if(el.innerHTML!==tip)el.innerHTML=tip;
}
function toast(message,kind=""){
  if(!toastStack){toastStack=document.createElement("div");toastStack.className="capital-toast-stack";document.body.appendChild(toastStack);}
  const el=document.createElement("div");el.className=`capital-toast ${kind}`;el.textContent=message;toastStack.appendChild(el);
  while(toastStack.children.length>4)toastStack.firstElementChild.remove();
  el.addEventListener("animationend",e=>{
    if(e.animationName==="capitalToastIn"){
      el.style.animation="capitalToastOut .24s ease forwards";
      el.addEventListener("animationend",()=>el.remove(),{once:true});
    }
  },{once:true});
}
function isFastPace(){
  const totalCash=players.reduce((sum,p)=>sum+Math.max(0,p.money||0),0);
  return completedRounds>=20||(players.length>0&&totalCash<=(selectedStartingMoney||1500)*players.length*.45);
}
function updateFastPace(){
  // Once activated the mode stays on; toggling it back off made the announcement repeat.
  if(!gameSettings.lateGameRentBoost)return;
  if(!fastPace&&isFastPace()){
    fastPace=true;
    toast("Late-game rent boost: rents are up 25%","gold");
    log("Fast-paced mode activated: all rents increased by 25%.");
  }
}
function appendLogMessage(msg){
  const ul=document.getElementById("eventlog"),localized=msg;
  if(ul){
    const li=document.createElement("li");li.textContent=localized;
    const m=String(msg);
    if(/purchased|receives|collects|built a house|built a hotel|sold buildings|unmortgaged|traded|received/i.test(m))li.classList.add("capital-log-income");
    else if(/pays rent|pays .*tax|penalty|fine|bankrupt|mortgaged|cannot pay/i.test(m))li.classList.add("capital-log-rent");
    else if(/community chest|chance|draws a/i.test(m))li.classList.add("capital-log-card");
    else if(/trade|offer/i.test(m))li.classList.add("capital-log-trade");
    else if(/auction|bids/i.test(m))li.classList.add("capital-log-auction");
    else li.classList.add("capital-log-system");
    ul.appendChild(li);
  }
}
function renderEventLog(){
  const ul=document.getElementById("eventlog");
  if(!ul)return;
  ul.innerHTML="";
  gameLog.slice(-80).reverse().forEach(appendLogMessage);
  ul.scrollTop=0;
  const q=document.getElementById("quickLog");
  if(q&&gameLog.length)q.textContent=gameLog[gameLog.length-1];
}
function log(msg){
  const text=String(msg);
  gameLog.push(text);
  if(gameLog.length>80)gameLog=gameLog.slice(-80);
  if(mp.active&&mp.host)mpRealtimeEvent("LOG",{message:text});
  const ul=document.getElementById("eventlog");
  if(ul){
    // Newest event is displayed first, matching the existing game UI.
    const localized=text;
    const li=document.createElement("li");li.textContent=localized;
    const m=text;
    if(/purchased|receives|collects|built a house|built a hotel|sold buildings|unmortgaged|traded|received/i.test(m))li.classList.add("capital-log-income");
    else if(/pays rent|pays .*tax|penalty|fine|bankrupt|mortgaged|cannot pay/i.test(m))li.classList.add("capital-log-rent");
    else if(/community chest|chance|draws a/i.test(m))li.classList.add("capital-log-card");
    else if(/trade|offer/i.test(m))li.classList.add("capital-log-trade");
    else if(/auction|bids/i.test(m))li.classList.add("capital-log-auction");
    else li.classList.add("capital-log-system");
    ul.insertBefore(li,ul.firstChild);
    ul.scrollTo({top:0,behavior:"smooth"});
    while(ul.children.length>80)ul.removeChild(ul.lastChild);
  }
  const q=document.getElementById("quickLog");if(q)q.textContent=text;
}
