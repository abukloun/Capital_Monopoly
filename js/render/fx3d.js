"use strict";
/* ---------- CAPITAL 3D FX LAYER (experimental, fully reversible) ----------
   Visual-only effects. Each effect reads game state and animates 3D objects;
   none writes game state or changes timing/logic. Wrapped entry points ALWAYS
   run the original game function first, unchanged — the 3D effect is appended
   afterwards and can never precede confirmation.
   To remove this entire experiment: git reset --hard stable-3d-before-polish
   (2D, rules, movement, multiplayer and Supabase are never touched here.) */
const cap3dFx={floaters:[],pulse:null,enabled:true};
function cap3dFxPruneFloaters(){
  while(cap3dFx.floaters.length>4){
    const f=cap3dFx.floaters.shift();
    try{if(f.spr.parent)f.spr.parent.remove(f.spr);}catch(_){}
    try{f.tex.dispose();}catch(_){}
    try{f.mat.dispose();}catch(_){}
  }
}
/* Money floaters.
   A single turn can raise two of them at once: passing GO pays +200 and
   landing on someone's property charges rent, and both fire within the same
   tile action. They used to spawn at the same height and rise at the same
   speed, so the two numbers drew on top of each other and neither could be
   read.

   Each floater is now placed in the first free slot of a small stack above the
   piece, and nudged sideways a little, so two numbers in one turn sit at
   different heights and different horizontal offsets. A slot is only reused
   once whatever occupied it has gone. */
const cap3dFxFloaterSlots=[
  {y:1.35,x:0},{y:1.95,x:0.34},{y:2.55,x:-0.34},{y:3.15,x:0}
];
function cap3dFxPickSlot(now){
  const live=cap3dFx.floaters;
  for(let i=0;i<cap3dFxFloaterSlots.length;i++){
    let taken=false;
    for(let j=0;j<live.length;j++){
      if(live[j].slot===i&&(now-live[j].t0)/live[j].life<1){taken=true;break;}
    }
    if(!taken)return i;
  }
  // Everything is busy, which needs four amounts in one turn. Wrap to the
  // oldest rather than stacking on top of a number that is still readable.
  let oldest=0;
  for(let j=1;j<live.length;j++)if(live[j].t0<live[oldest].t0)oldest=j;
  return live[oldest].slot;
}
function cap3dFxFloat(pl,amount){
  if(!cap3dFx.enabled)return;
  if(boardView!=="3d"||!cap3d.ready||!cap3d.scene||!pl||!amount)return;
  try{
    const slot=cap3d.tokens.get(pl.id);
    const at=slot&&slot.group?slot.group.position:{x:0,z:0};
    const now=performance.now();
    const idx=cap3dFxPickSlot(now);
    const place=cap3dFxFloaterSlots[idx];
    const cv=document.createElement("canvas");cv.width=256;cv.height=96;
    const ctx=cv.getContext("2d");
    const txt=(amount>0?"+$":"−$")+Math.abs(Math.round(amount));
    ctx.font="800 46px Inter,system-ui,sans-serif";ctx.textAlign="center";ctx.textBaseline="middle";
    ctx.lineWidth=7;ctx.strokeStyle="rgba(4,7,12,.9)";ctx.strokeText(txt,128,50);
    ctx.fillStyle=amount>0?"#5ee3a0":"#ff8a96";ctx.fillText(txt,128,50);
    const tex=new THREE.CanvasTexture(cv);tex.encoding=THREE.sRGBEncoding;
    const mat=new THREE.SpriteMaterial({map:tex,transparent:true,depthTest:false});
    const spr=new THREE.Sprite(mat);spr.scale.set(1.5,0.56,1);
    spr.position.set(at.x+place.x,place.y,at.z);
    cap3d.scene.add(spr);
    // A new floater eases into its slot rather than appearing there, so the
    // stack reads as numbers stacking up instead of two things blinking in.
    cap3dFx.floaters.push({spr:spr,tex:tex,mat:mat,t0:now,life:1400,slot:idx,x0:at.x+place.x,y0:place.y});
    cap3dFxPruneFloaters();
  }catch(_){}
}
/* Double celebration.
   A double used to be one more line in the event log and a line of text in
   the panel. It is the one roll the crowd cheers for, so it gets said out
   loud in the 3D view: both dice take a gold cast, a ring fires outward from
   under them, and the number over the board punches up. Visual only, it
   writes nothing but its own timers. */
function cap3dFxDouble(){
  if(!cap3dFx.enabled)return;
  if(boardView!=="3d"||!cap3d.ready||!cap3d.scene)return;
  try{
    const now=performance.now();
    if(!cap3d.doubleRing){
      const ring=new THREE.Mesh(
        new THREE.RingGeometry(0.42,0.52,48),
        new THREE.MeshBasicMaterial({color:0xf6d365,transparent:true,opacity:0,side:THREE.DoubleSide,depthWrite:false})
      );
      ring.rotation.x=-Math.PI/2;ring.visible=false;cap3d.scene.add(ring);
      cap3d.doubleRing=ring;
    }
    const ring=cap3d.doubleRing;
    // Ring starts under the dice, which sit either side of the board centre.
    ring.position.set(0,0.02,0);
    ring.visible=true;
    cap3d.doubleT=now;
  }catch(_){}
}
function cap3dFxDoubleTick(now){
  const ring=cap3d&&cap3d.doubleRing;
  if(!ring||!ring.visible)return;
  const t=(now-cap3d.doubleT)/900;
  if(t>=1){ring.visible=false;ring.material.opacity=0;return;}
  // Two rings' worth of motion compressed into one: a fast burst that settles.
  const s=0.5+Math.pow(t,0.55)*3.4;
  ring.scale.set(s,s,1);
  ring.material.opacity=(1-t)*(1-t)*0.85;
}
function cap3dFxPurchase(p,t){
  if(!cap3dFx.enabled)return;
  if(boardView!=="3d"||!cap3d.ready||!t)return;
  try{
    const entry=cap3d.tiles.get(Number(t.id));
    if(!entry||!entry.ring)return;
    cap3dFx.pulse={entry:entry,t0:performance.now(),life:900};
  }catch(_){}
}
function cap3dFxTick(now,dt){
  if(!cap3dFx.enabled)return;
  if(boardView!=="3d"||!cap3d.ready||!cap3d.scene)return;
  const reduced=cap3dReducedMotion;
  try{
    for(let i=cap3dFx.floaters.length-1;i>=0;i--){
      const f=cap3dFx.floaters[i];
      const k=(now-f.t0)/f.life;
      if(k>=1){
        try{if(f.spr.parent)f.spr.parent.remove(f.spr);}catch(_){}
        try{f.tex.dispose();}catch(_){}
        try{f.mat.dispose();}catch(_){}
        cap3dFx.floaters.splice(i,1);continue;
      }
      // Rise, and ease in from just below the assigned slot, so a number never
      // appears at a height another one is already using.
      f.rise=(f.rise||0)+dt*0.85;
      const enter=Math.min(1,k/0.18);
      const ease=1-Math.pow(1-enter,3);
      f.spr.position.y=f.y0+f.rise-(1-ease)*0.55;
      f.mat.opacity=Math.min(1,ease)*(1-k*k);
    }
    const pu=cap3dFx.pulse;
    if(pu&&pu.entry){
      const k=(now-pu.t0)/pu.life;
      if(k>=1){try{pu.entry.ring.scale.set(1,1,1);}catch(_){}cap3dFx.pulse=null;}
      else{
        const s=1+Math.sin(Math.PI*Math.min(1,k))*0.3;
        try{pu.entry.ring.scale.set(s,s,1);}catch(_){}
      }
    }
    if(!reduced){
      const cur=players[turn];
      if(cur&&!cur.bankrupt){
        const slot=cap3d.tokens.get(cur.id);
        if(slot&&slot.group&&slot.group.visible&&!slot.animating){
          slot.group.position.y+=Math.sin(now/1000*2.1)*0.012;
        }
      }
    }
  }catch(_){}
}
/* ---------- 3D building growth + monopoly pulse (visual only) ----------
   cap3dSync scales a newly built house/hotel down to almost nothing; this
   tick eases it back to full size. Purely visual: it writes only `.scale`
   on meshes that cap3dSync already decided to show, never game state and
   never visibility. Skipped entirely under prefers-reduced-motion, where
   cap3dSync sets scale to 1 directly. */
const cap3dGrow={life:340};
/* Each entry keeps its own grow state, so a new house starting cannot disturb
   one that is already mid-animation. `from` is the level the buildings
   currently sit at, and is advanced to `to` when the animation ends. */
function cap3dGrowStart(entry,lvl){
  if(!entry)return;
  if(cap3dReducedMotion){entry.grow=null;cap3dGrowSettle(entry);return;}
  const list=[];
  if(lvl>=1&&lvl<=4)entry.houses.forEach(function(hg){if(hg.visible)list.push(hg);});
  else if(lvl===5&&entry.hotel.visible)list.push(entry.hotel);
  if(!list.length){entry.grow=null;cap3dGrowSettle(entry);return;}
  list.forEach(function(g){g.scale.set(0.01,0.01,0.01);});
  entry.grow={t0:0,to:lvl};
}
function cap3dGrowSettle(entry){
  const set=function(g){try{g.scale.set(1,1,1);}catch(_){}};
  if(entry.houses)entry.houses.forEach(set);
  if(entry.hotel)set(entry.hotel);
}
function cap3dGrowTick(now){
  if(!cap3d.ready||!cap3d.scene)return;
  if(cap3dReducedMotion)return;
  cap3d.tiles.forEach(function(entry){
    const gr=entry&&entry.grow;if(!gr)return;
    if(!gr.t0)gr.t0=now;
    const k=Math.min(1,(now-gr.t0)/cap3dGrow.life);
    // easeOutBack: a small overshoot so the building lands with some weight
    const e=1+2.2*Math.pow(k-1,3)+1.2*Math.pow(k-1,2);
    const s=Math.max(0.01,e);
    const apply=function(g){try{g.scale.set(s,s,s);}catch(_){}};
    if(gr.to>=1&&gr.to<=4)entry.houses.forEach(function(hg){if(hg.visible)apply(hg);});
    else if(gr.to===5)apply(entry.hotel);
    if(k>=1){cap3dGrowSettle(entry);entry.grow=null;}
  });
}
function cap3dLoop(ts){
  if(!cap3d.running)return;
  cap3d.raf=requestAnimationFrame(cap3dLoop);
  try{
    if(document.hidden||boardView!=="3d"||!gameWrap||gameWrap.style.display==="none")return;
    const dt=Math.min(0.05,cap3d.lastTs?(ts-cap3d.lastTs)/1000:0.016);cap3d.lastTs=ts;
    const reduced=cap3dReducedMotion;
    const c=cap3d.cam;
    const k=reduced?1:Math.min(1,dt*7);
    c.theta+=(c.tTheta-c.theta)*k;c.phi+=(c.tPhi-c.phi)*k;
    /* Re-fit when the orbit has moved since the last fit, so tilting the board
       keeps it framed instead of letting a corner slide off the edge. Keyed on
       the TARGET angle, not the animated one, so it runs once per drag rather
       than once per frame, and skipped entirely once the player has zoomed -
       their framing is theirs. The existing halfH lerp then eases the change in
       instead of snapping. */
    if(!cap3d.userZoom&&(c.tTheta!==cap3d._fitTheta||c.tPhi!==cap3d._fitPhi))cap3dFitCamera(false);
    cap3d.halfH+=(cap3d.tHalfH-cap3d.halfH)*k;
    cap3dApplyFrustum();
    const sp=Math.sin(c.phi),y=Math.cos(c.phi),dist=c.dist;
    cap3d.camera.position.set(c.target.x+dist*sp*Math.cos(c.theta),c.target.y+dist*y,c.target.z+dist*sp*Math.sin(c.theta));
    cap3d.camera.lookAt(c.target);
    cap3dSync(false);
    const t=ts/1000;
    cap3d.tokens.forEach(function(slot){
      if(!slot.group.visible)return;
      if(slot.animating)return; // driven by cap3dAnimateMove3D until it resolves
      const v=slot.vis;if(v.tx==null)return;
      const dx=v.tx-v.x,dz=v.tz-v.z,dist=Math.hypot(dx,dz);
      if(dist>6){v.x=v.tx;v.z=v.tz;}
      else{const s=Math.min(1,dt*(dist>0.6?5:8));v.x+=dx*s;v.z+=dz*s;}
      const moving=dist>0.02;
      const hop=(moving&&!reduced)?Math.abs(Math.sin(t*9))*0.07:0;
      slot.group.position.set(v.x,0.15+hop,v.z);
      if(slot.glow.visible&&!reduced)slot.glow.material.emissiveIntensity=0.65+Math.sin(t*4)*0.3;
    });
    // Monopoly crown breathes slowly so a completed group is findable at a
    // glance without being loud. Skipped under reduced motion.
    if(!reduced)cap3d.tiles.forEach(function(entry){
      if(!entry.crown||!entry.crown.visible)return;
      const s=1+Math.sin(t*2.2)*0.045;
      try{entry.crown.scale.set(s,s,1);}catch(_){}
    });
    cap3dFxTick(ts,dt);
    cap3dFxDoubleTick(ts);
    cap3dGrowTick(ts);
    cap3dDiceTick(ts,dt,reduced,state===STATES.ROLLING);
    cap3d.renderer.render(cap3d.scene,cap3d.camera);
  }catch(err){try{console.warn("CAPITAL 3D frame failed",err);}catch(_){}}
}
function cap3dShowHud(){
  try{
    // Keep the shared dice and roll control in the upper-left corner of the
    // 3D viewport so the player uses the same action in both board modes.
    const slot=document.getElementById("cap3dControls");
    if(slot&&centerEl&&centerEl.parentNode!==slot){slot.appendChild(centerEl);}
  }catch(_){}
}
function cap3dShowBoard(){
  try{
    if(centerEl&&boardEl&&centerEl.parentNode!==boardEl){boardEl.appendChild(centerEl);}
  }catch(_){}
}
function cap3dApplyVisibility(){
  // Visibility is owned by the view-3d mode class on #gameWrap (see CSS).
  // No inline display styles here: baseline #gameWrap .board{display:grid!important}
  // overrides inline styles, so only a higher-specificity stylesheet rule can hide 2D.
  const inGame=!!(gameWrap&&gameWrap.style.display!=="none");
  if(boardView==="3d"&&inGame){
    cap3dShowHud();
    cap3dResize();
  }else{
    if(inGame)cap3dShowBoard();
  }
}
function cap3dStart(){
  if(boardView!=="3d")return;
  if(!gameWrap||gameWrap.style.display==="none")return;
  cap3dApplyVisibility();
  cap3dEnsureThree().then(function(){
    if(boardView!=="3d")return;
    const fx=document.getElementById("cap3dLoading");if(fx)fx.remove();
    if(!cap3d.ready){if(!cap3dInit())return;}
    cap3dApplyVisibility();cap3d.userZoom=false;cap3dResize();cap3dFitCamera(true);cap3dSync(true);
    try{var _wr=document.getElementById("cap3dWrap");console.log("[CAPITAL 3D viewport]",{sceneWidth:_wr.clientWidth,sceneHeight:_wr.clientHeight,canvasWidth:cap3d.renderer.domElement.clientWidth,canvasHeight:cap3d.renderer.domElement.clientHeight,aspect:(_wr.clientWidth/Math.max(1,_wr.clientHeight)).toFixed(2)});}catch(_){}
    if(!cap3d.running){cap3d.running=true;cap3d.lastTs=0;cap3d.raf=requestAnimationFrame(cap3dLoop);}
  }).catch(function(){
    const wrap=document.getElementById("cap3dWrap");
    if(wrap&&!document.getElementById("cap3dLoading")){
      const d=document.createElement("div");d.id="cap3dLoading";
      d.textContent="3D engine failed to load. Staying in 2D.";
      wrap.appendChild(d);
    }
    toast("3D engine failed to load (network). Staying in 2D.","warn");
    setBoardView("2d");
  });
  if(!cap3d.ready&&!document.getElementById("cap3dLoading")){
    const wrap2=document.getElementById("cap3dWrap");
    if(wrap2){const d=document.createElement("div");d.id="cap3dLoading";d.textContent="Loading 3D…";wrap2.appendChild(d);}
  }
}
function cap3dStop(){
  cap3d.running=false;
  if(cap3d.raf)try{cancelAnimationFrame(cap3d.raf);}catch(_){}
  cap3d.raf=0;
  // Drop any in-flight growth so returning to 2D mid-animation does not
  // leave a house stuck at scale 0.01 when 3D is switched back on.
  try{cap3d.tiles.forEach(function(entry){if(entry){entry.grow=null;cap3dGrowSettle(entry);}});}catch(_){}
}
function setBoardView(v){
  boardVisualDirty=true;
  boardView=(v==="3d")?"3d":"2d";
  try{localStorage.setItem(BOARD_VIEW_KEY,boardView);}catch(_){}
  const outer=document.querySelector("#gameWrap .board-outer");
  if(outer)outer.classList.toggle("view-3d",boardView==="3d");
  if(boardEl)boardEl.classList.toggle("view-3d",boardView==="3d");
  if(gameWrap)gameWrap.classList.toggle("view-3d",boardView==="3d");
  const btn=document.getElementById("viewToggleBtn");
  if(btn){
    const is3d=boardView==="3d";
    btn.textContent=is3d?"2D":"3D";
    btn.setAttribute("aria-pressed",is3d?"true":"false");
    btn.title=(is3d?"Switch to 2D view":"Switch to 3D view");
  }
  if(boardView==="3d"){cap3d.failed=false;cap3dStart();}
  else{cap3dStop();cap3dApplyVisibility();invalidateTokenPoints();try{renderTokens();renderPlayers();updateBadge();}catch(_){}}
}
function toggleBoardView(){setBoardView(boardView==="3d"?"2d":"3d");toast(boardView==="3d"?("3D board on"):("2D board on"),"gold");}
function initBoardView(){
  let v="2d";
  try{v=localStorage.getItem(BOARD_VIEW_KEY)||"2d";}catch(_){}
  boardView=(v==="3d")?"3d":"2d";
  const btn=document.getElementById("viewToggleBtn");
  if(btn){
    const is3d=boardView==="3d";
    btn.textContent=is3d?"2D":"3D";
    btn.setAttribute("aria-pressed",is3d?"true":"false");
  }
  document.getElementById("viewToggleBtn")?.addEventListener("click",function(e){e.preventDefault();e.stopPropagation();toggleBoardView();});
  try{
    const gw=document.getElementById("gameWrap");
    if(gw&&window.MutationObserver){
      let last=gw.style.display;
      new MutationObserver(function(){const cur=gw.style.display;if(cur!==last){last=cur;try{invalidateTokenPoints();cap3dApplyVisibility();if(boardView==="3d"&&cur!=="none")cap3dStart();}catch(_){}}}).observe(gw,{attributes:true,attributeFilter:["style"]});
    }
  }catch(_){}
  try{cap3dApplyVisibility();if(boardView==="3d")cap3dStart();}catch(_){}
}
window.toggleBoardView=toggleBoardView;window.setBoardView=setBoardView;window.Cap3d={sync:function(){try{cap3dSync(true);}catch(_){}},setFx:function(on){cap3dFx.enabled=!!on;return cap3dFx.enabled;}};
