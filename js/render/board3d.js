"use strict";
/* ---------- Board 2D / 3D view + FULL 3D renderer (additive) ----------
   Architecture (never violated):
     ONE game logic + ONE game state (players, TILES, turn, state, lastDice…)
     └── 2D renderer (existing DOM board, stable baseline, untouched)
     └── 3D renderer (this section, Three.js, read-only, never writes state)
   3D never duplicates logic/state/turns/sync. It visualizes authoritative state.
   Clicks in 3D call the SAME functions as 2D (openPropertyModal). */
const BOARD_VIEW_KEY="capital.view.v1";
/* The default 3D camera angle.

   Isometric means a 35.264deg elevation - arctan(1/sqrt2), the angle where the
   three axes foreshorten equally and a cube still reads as a cube. The board was
   being framed from 39.6deg, which is not isometric and, more to the point,
   squashes the diamond LESS than isometric does: the board is square, so at a
   lower elevation its silhouette gets wider relative to its height and more of
   the viewport width can be used. This is the angle that fills the screen best
   while still showing plenty of the side walls.

   phi is the POLAR angle from +Y, so it is the complement: 90 - 35.264. */
const CAP3D_ISO_ELEV=Math.atan(1/Math.SQRT2);          // 35.264deg
const CAP3D_ISO_PHI=Math.PI/2-CAP3D_ISO_ELEV;          // 54.736deg
let cap3d={ready:false,loading:false,failed:false,running:false,raf:0,renderer:null,scene:null,camera:null,raycaster:null,pointerNDC:null,tmpV:null,tiles:new Map(),tokens:new Map(),dice:[],hitMeshes:[],hovered:-1,lastTileSig:new Map(),lastTokSig:new Map(),prevStateKey:"",prevDiceKey:"",cam:{theta:Math.PI*0.25,phi:CAP3D_ISO_PHI,tTheta:Math.PI*0.25,tPhi:CAP3D_ISO_PHI,dist:60,radius:17,tRadius:17,target:null},drag:null,pinch:0,centerSlot:null,ro:null,spin:0,userZoom:false,halfH:14,tHalfH:14,vw:0,vh:0,boardBox:null};
// Evaluated once: matchMedia() constructs + evaluates on every call, so it
// must never run per frame (perf audit).
let cap3dReducedMotion=false;
try{
  const cap3dRMQ=window.matchMedia("(prefers-reduced-motion: reduce)");
  cap3dReducedMotion=!!(cap3dRMQ&&cap3dRMQ.matches);
  const cap3dRMUpdate=function(e){cap3dReducedMotion=!!(e&&e.matches);};
  if(cap3dRMQ&&cap3dRMQ.addEventListener)cap3dRMQ.addEventListener("change",cap3dRMUpdate);
  else if(cap3dRMQ&&cap3dRMQ.addListener)cap3dRMQ.addListener(cap3dRMUpdate);
}catch(_){}
function cap3dBoardXZ(id){const pos=gridPos(Number(id)||0);return {x:(pos.c-6)*1.04,z:(pos.r-6)*1.04};}
function cap3dEnsureThree(){
  if(window.THREE&&window.THREE.Scene)return Promise.resolve(window.THREE);
  if(cap3d.loading)return cap3d.loadPromise;
  cap3d.loading=true;
  cap3d.loadPromise=new Promise(function(resolve,reject){
    let done=false;
    const ok=function(){if(done)return;done=true;cap3d.loading=false;resolve(window.THREE);};
    const fail=function(){if(done)return;done=true;cap3d.loading=false;reject(new Error("3d-load-failed"));};
    if(window.THREE&&window.THREE.Scene){ok();return;}
    // Same build from several hosts, tried in order, so one blocked or down CDN
    // does not take the 3D board with it.
    const urls=["vendor/three.min.js","https://cdn.jsdelivr.net/npm/three@0.152.2/build/three.min.js","https://cdnjs.cloudflare.com/ajax/libs/three.js/r152/three.min.js","https://unpkg.com/three@0.152.2/build/three.min.js"];
    const tryLoad=function(i){
      if(done)return;
      if(i>=urls.length){fail();return;}
      const s=document.createElement("script");
      s.src=urls[i];
      s.async=true;
      const timer=setTimeout(function(){s.onload=s.onerror=null;tryLoad(i+1);},8000);
      s.onload=function(){clearTimeout(timer);(window.THREE&&window.THREE.Scene)?ok():tryLoad(i+1);};
      s.onerror=function(){clearTimeout(timer);tryLoad(i+1);};
      document.head.appendChild(s);
    };
    tryLoad(0);
  });
  return cap3d.loadPromise;
}
function cap3dMakeTextCanvas(w,h){const c=document.createElement("canvas");c.width=w;c.height=h;return [c,c.getContext("2d")];}
/* ---------- 3D tile typography ----------

   Everything here exists because of one measured fact. At the default framing a
   0.96-unit tile projects to roughly an 84x48px diamond, and the tile top is a
   flat texture, so:

       on-screen text height = (fontPx / textureSize) * 43.5

   The old renderer drew the name and the price at 30px into a 256px texture,
   which is 30/256*43.5 = 5.1 physical pixels. Five-pixel text is not a
   contrast problem or a 3D-transform problem, it is simply too small to read,
   and nothing about lighting or material would have fixed it.

   The texture's two axes foreshorten EQUALLY under this camera (both map to a
   50.3px vector), so the text is rotated ~30 degrees and mildly squashed but not
   distorted, and no corrective scaling is needed - it only has to be bigger.

   The hard limit that follows: the tile's baseline is ~50px long, so at a
   readable cap height only ~6-7 characters fit per line. The real names run
   10-18 characters, so the board can carry a SHORT label and nothing more. The
   full name is not lost - the tile already has a crisp DOM tooltip on hover
   and a full property panel on click - it is just not available from the board
   itself, which is a property of the geometry rather than of this code. */

const CAP3D_TILE_TEX=512;
const CAP3D_TILE_FONT='Inter,"SF Pro Display","Segoe UI",system-ui,-apple-system,sans-serif';
/* Text is kept inside this box. The outer margin is not decoration: the tile's
   own gold colour rail is a separate mesh sitting on the top face near one
   edge, and anything painted in the outer band can end up underneath it. */
const CAP3D_TILE_SAFE_X=0.925;
const cap3dMaxAnisotropy=function(){
  // Called from cap3dInit, after the renderer exists - not eagerly, because
  // capabilities are not available until then.
  try{return cap3d.renderer&&cap3d.renderer.capabilities?cap3d.renderer.capabilities.getMaxAnisotropy():8;}
  catch(_){return 8;}
};
/* Shorten the street-type suffixes rather than truncating mid-word.
   "Concert Boulevard" becomes "Concert Blvd" instead of "Concert B…", which is
   the difference between a label a player can read and one they have to guess
   at. */
const CAP3D_STREET_EN=[["Boulevard","Blvd"],["Avenue","Ave"],["Street","St"],["Promenade","Prom"],
                       ["Company","Co"],["Square","Sq"],["Lane","Ln"],["Works","Works"],["Quay","Quay"]];
function cap3dShortLabel(s){
  let x=" "+String(s==null?"":s).trim()+" ";
  for(let i=0;i<CAP3D_STREET_EN.length;i++){
    x=x.replace(new RegExp("\\b"+CAP3D_STREET_EN[i][0]+"\\b","gi"),CAP3D_STREET_EN[i][1]);
  }
  return x.replace(/\s+/g," ").trim().replace(/\.$/,"");
}
/* The special squares are not properties and have no price line, so they get a
   compact label of their own instead of a name squeezed into the property
   layout. Long stock phrases collapse to the one word that identifies them:
   "VACATION" and "JAIL / JUST VISITING" would otherwise be the two longest
   labels on the board and would shrink every other tile to match them. */
const CAP3D_SPECIAL_LABEL={
  chest:{en:["COMMUNITY","CHEST"]},
  chance:{en:["CHANCE"]},
  vacation:{en:["VACATION"]},
  gotojail:{en:["TO","JAIL"]},
  jail:{en:["JAIL"]},
  go:{en:["GO","START"]}
};
/* Choose the largest font size at which every line fits the safe width.
   The old code picked a size from the character count, which is a guess; at 13
   characters it dropped to 24px and at 21 to 20px regardless of whether those
   actually fitted, and then handed fillText a 230px maxWidth that silently
   condensed anything still too wide. measureText does not guess. */
function cap3dFitFont(ctx,lines,maxW,hi,lo,weight){
  let f=hi;
  while(f>lo){
    ctx.font=weight+" "+f+"px "+CAP3D_TILE_FONT;
    let widest=0;
    for(let i=0;i<lines.length;i++)widest=Math.max(widest,ctx.measureText(lines[i]).width);
    if(widest<=maxW)return f;
    f-=2;
  }
  ctx.font=weight+" "+lo+"px "+CAP3D_TILE_FONT;
  return lo;
}
/* Break one over-long word across two lines with a hyphen.

   Splitting dead in the middle gives "Imperi-/al". Looking a few characters
   either side of the midpoint for a vowel boundary gives "Impe-/rial",
   which is a real syllable boundary in both Latin and Cyrillic and reads as a
   word being broken rather than as corruption. Falls back to the midpoint when
   the word offers no vowel anywhere near it. */
function cap3dHyphenSplit(word){
  const s=String(word);
  const vowels="aeiouyAEIOUY";
  const mid=Math.ceil(s.length/2);
  let best=-1;
  for(let d=0;d<=3;d++){
    const a=mid-d,b=mid+d;
    if(a>=3&&a<=s.length-3&&vowels.indexOf(s[a-1])>=0){best=a;break;}
    if(b>=3&&b<=s.length-3&&vowels.indexOf(s[b-1])>=0){best=b;break;}
  }
  if(best<0)best=mid;
  return [s.slice(0,best)+"-",s.slice(best)];
}
/* Split a label over at most two lines, balanced, so "Copper Street" reads as
   COPPER / STREET rather than one long line and one stub. */
function cap3dWrapLabel(s){
  const words=String(s).split(" ").filter(Boolean);
  if(words.length<2)return [s];
  let best=words,bestCost=Infinity;
  for(let i=1;i<words.length;i++){
    const a=words.slice(0,i).join(" "),b=words.slice(i).join(" ");
    const cost=Math.abs(a.length-b.length);
    if(cost<bestCost){bestCost=cost;best=[a,b];}
  }
  return best;
}
function cap3dTileParts(t){
  let raw="";try{raw=boardTileLabel(t)||tileLabel(t)||"";}catch(_){raw=t.name||"";}
  const en=lang==="en";
  const isProp=t.type==="prop"||t.type==="station"||t.type==="util";
  /* The only tile that carries a number instead of a word, and the one players
     land on most, so it keeps a price plate. */
  if(t.type==="go")return {lines:(CAP3D_SPECIAL_LABEL.go[en?"en":"ru"]).slice(),price:"+$200"};
  if(isProp)return {lines:cap3dWrapLabel(cap3dShortLabel(raw)),price:"$"+(t.price||0)};
  if(t.type==="tax")return {lines:cap3dWrapLabel(cap3dShortLabel(raw)),price:"$"+(t.amount||0)};
  const sp=CAP3D_SPECIAL_LABEL[t.type];
  if(sp)return {lines:sp[en?"en":"ru"].slice(),price:""};
  return {lines:cap3dWrapLabel(cap3dShortLabel(raw)),price:""};
}
function cap3dTileGroupColour(t){
  return (t.type==="prop")?(GROUP_UI[t.group]||"#7183ff")
    :t.type==="station"?"#8391a7":t.type==="util"?"#35d3c0"
    :t.type==="tax"?"#e8b64c":t.type==="chance"?"#7b86ff":t.type==="chest"?"#f4c95d":"#3b4a61";
}
function cap3dRoundRect(ctx,x,y,w,h,r){
  if(ctx.roundRect){ctx.beginPath();ctx.roundRect(x,y,w,h,r);return;}
  ctx.beginPath();
  ctx.moveTo(x+r,y);ctx.lineTo(x+w-r,y);ctx.quadraticCurveTo(x+w,y,x+w,y+r);
  ctx.lineTo(x+w,y+h-r);ctx.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  ctx.lineTo(x+r,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-r);
  ctx.lineTo(x,y+r);ctx.quadraticCurveTo(x,y,x+r,y);
  ctx.closePath();
}
function cap3dTileTopTexture(t){
  const entry=cap3d.tiles.get(t.id);
  if(!entry)return;
  const cv=entry.cv,ctx=entry.ctx;
  const W=CAP3D_TILE_TEX,H=CAP3D_TILE_TEX;
  ctx.clearRect(0,0,W,H);
  /* A shallow vertical lift instead of a flat fill. The tile must still read
     as the same navy it always was; this is a few percent of range, not a
     different colour. */
  const bg=ctx.createLinearGradient(0,0,0,H);
  bg.addColorStop(0,"#1e2a3c");bg.addColorStop(1,"#111a28");
  ctx.fillStyle=bg;ctx.fillRect(0,0,W,H);

  const col=cap3dTileGroupColour(t);
  /* Colour band, down from 17% of the tile. Every point of that is text height
     the name cannot have, and the group is already carried by the gold rail
     mesh on the tile's edge and by the plaza colour. */
  const band=Math.round(H*0.105);
  ctx.fillStyle=col;ctx.fillRect(0,0,W,band);
  ctx.fillStyle="rgba(255,255,255,.26)";ctx.fillRect(0,band,W,Math.round(H*0.011));

  const parts=cap3dTileParts(t);
  const safeW=W*CAP3D_TILE_SAFE_X;
  ctx.textAlign="center";ctx.textBaseline="middle";

  /* Name. One line is centred a little above the middle; two lines straddle it,
     so the block reads the same whichever way a label falls. */
  let lines=parts.lines.filter(Boolean);
  const priceOn=!!parts.price;
  const nameTop=band+Math.round(H*0.045);
  const nameBottom=priceOn?Math.round(H*0.60):Math.round(H*0.88);
  const nameH=nameBottom-nameTop;
  if(lines.length){
    const lo=Math.max(70,Math.round(H*0.135));
    const hi=Math.max(lo,Math.round(nameH/(lines.length*1.18)));
    let fs=cap3dFitFont(ctx,lines,safeW,hi,lo,"800");
    /* One word with no space to break on that still will not fit even at the
       floor size - "Electric Company" is a long label, "Cathedral Quay" is
       thirteen more. Handing that to fillText as a maxWidth, which is what the
       old renderer did, condenses the glyphs sideways into something narrower
       and no easier to read. Break it across two lines with a hyphen instead,
       which keeps every letter and gives the word back some height. */
    ctx.font="800 "+fs+"px "+CAP3D_TILE_FONT;
    if(lines.length===1&&lines[0].length>9&&ctx.measureText(lines[0]).width>safeW){
      lines=cap3dHyphenSplit(lines[0]);
      fs=cap3dFitFont(ctx,lines,safeW,Math.max(lo,Math.round(nameH/2.36)),lo,"800");
    }
    const lh=fs*1.16;
    const y0=nameTop+(nameH-lines.length*lh)/2+lh/2;
    /* A soft dark shadow. At 30 degrees of rake and ~10px of cap height the
       glyphs sit over a busy lit surface, and a one-pixel offset lift is the
       difference between crisp and muddy without touching the colour. */
    ctx.fillStyle="rgba(4,8,14,.55)";
    for(let i=0;i<lines.length;i++)ctx.fillText(lines[i],W/2,y0+i*lh+Math.max(2,fs*0.055),safeW);
    ctx.fillStyle="#f4f8fd";
    for(let i=0;i<lines.length;i++)ctx.fillText(lines[i],W/2,y0+i*lh,safeW);
  }

  /* Price. This is the single most useful thing on a tile and it used to get
     exactly the same treatment as the name, in a muted gold, with no plate. It
     now gets its own ground, a larger size and a heavier weight, which is worth
     more than any amount of extra contrast tuning on the name. The plate is
     sized from the type so the number is the largest element on the tile. */
  if(priceOn){
    const txt=parts.price;
    const ph=Math.round(H*0.31);
    const pfs=Math.round(ph*0.82);
    ctx.font="900 "+pfs+"px "+CAP3D_TILE_FONT;
    const tw=ctx.measureText(txt).width;
    const pw=Math.min(W*0.92,tw+Math.round(H*0.13));
    const px=Math.round((W-pw)/2),py=Math.round(H*0.605);
    ctx.fillStyle="rgba(6,11,19,.74)";
    cap3dRoundRect(ctx,px,py,pw,ph,Math.round(ph*0.3));ctx.fill();
    ctx.strokeStyle="rgba(244,201,93,.38)";ctx.lineWidth=Math.max(2,Math.round(H*0.006));
    cap3dRoundRect(ctx,px,py,pw,ph,Math.round(ph*0.3));ctx.stroke();
    ctx.textAlign="center";ctx.textBaseline="middle";
    ctx.fillStyle="#ffd873";
    ctx.shadowColor="rgba(0,0,0,.6)";ctx.shadowBlur=Math.round(H*0.022);
    ctx.fillText(txt,W/2,py+ph/2+Math.round(ph*0.03),pw-Math.round(H*0.035));
    ctx.shadowBlur=0;ctx.shadowColor="transparent";
  }

  /* Mortgaged. The old version scrimmed the whole tile and printed MORTGAGED at
     y=226, straight over the price. It now sits in the band under the price
     plate and leaves both the name and the number legible underneath - you
     still need to see what a mortgaged property costs. */
  if(t.mortgaged){
    const bh=Math.round(H*0.085);
    ctx.fillStyle="rgba(8,12,20,.66)";ctx.fillRect(0,H-bh,W,bh);
    ctx.fillStyle="#ff9aa6";ctx.font="800 "+Math.round(bh*0.62)+"px "+CAP3D_TILE_FONT;
    ctx.fillText(t.type==="prop"||t.type==="station"||t.type==="util"?"MORTGAGED":"MORTGAGED",W/2,H-bh/2,W*0.94);
  }
  entry.tex.needsUpdate=true;
}
/* The rounded die box used by the 3D scene AND by the 2D portrait renderer.
   One source of truth for the shape, so both views show the same object. */
function cap3dDieGeo(size=0.36){
  const g=new THREE.BoxGeometry(size,size,size,7,7,7);
  const pos=g.attributes.position,r=size*0.22,h=size/2;
  for(let i=0;i<pos.count;i++){
    const ox=pos.getX(i),oy=pos.getY(i),oz=pos.getZ(i);
    const cx=Math.max(-h+r,Math.min(h-r,ox)),cy=Math.max(-h+r,Math.min(h-r,oy)),cz=Math.max(-h+r,Math.min(h-r,oz));
    const dx=ox-cx,dy=oy-cy,dz=oz-cz,len=Math.hypot(dx,dy,dz);
    if(len>r){const k=r/len;pos.setXYZ(i,cx+dx*k,cy+dy*k,cz+dz*k);}
  }
  g.computeVertexNormals();
  return g;
}
function cap3dDieMaterials(){
  return [3,4,2,5,1,6].map(cap3dPipTexture).map(function(tx){
    return new THREE.MeshPhysicalMaterial({color:0xffffff,roughness:0.56,metalness:0,clearcoat:0,clearcoatRoughness:0.8,envMapIntensity:0,emissive:0x000000,map:tx});
  });
}
let cap2dLiveDice=null,cap2dDiceResizeBound=false;
function cap2dEnsureLiveDice(){
  if(cap2dLiveDice)return cap2dLiveDice;
  const T=window.THREE,stage=document.getElementById("diceStage");
  if(!T||!T.WebGLRenderer||!stage)return null;
  try{
    const canvas=document.createElement("canvas");canvas.className="cap-live-dice-canvas";canvas.setAttribute("aria-hidden","true");
    const renderer=new T.WebGLRenderer({canvas:canvas,alpha:true,antialias:true,preserveDrawingBuffer:false});
    renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));renderer.setClearColor(0x000000,0);
    if(T.SRGBColorSpace&&("outputColorSpace" in renderer))renderer.outputColorSpace=T.SRGBColorSpace;else if(T.sRGBEncoding)renderer.outputEncoding=T.sRGBEncoding;
    const scene=new T.Scene();scene.add(new T.HemisphereLight(0xffffff,0x9aa4b8,1.05));
    const key=new T.DirectionalLight(0xffffff,1.2);key.position.set(2.5,4,3);scene.add(key);
    const fill=new T.DirectionalLight(0xdfe8ff,.48);fill.position.set(-3,1,-2);scene.add(fill);
    const camera=new T.PerspectiveCamera(31,1,.1,30);camera.position.set(.15,2.95,4.05);camera.lookAt(0,0,0);
    const geo=cap3dDieGeo(1.1),mats=cap3dDieMaterials();
    const dice=[-1,1].map(function(side,i){const mesh=new T.Mesh(geo,mats);mesh.position.set(side*.75,0,0);mesh.quaternion.copy(cap3dDiceQuat(i?lastDice[1]:lastDice[0],new T.Quaternion(),i?-.78:.78));scene.add(mesh);return mesh;});
    stage.appendChild(canvas);stage.classList.add("cap-live-3d");
    cap2dLiveDice={T:T,renderer:renderer,scene:scene,camera:camera,dice:dice,canvas:canvas};
    const resize=function(){if(!cap2dLiveDice)return;const r=stage.getBoundingClientRect();if(r.width<2||r.height<2)return;renderer.setSize(Math.round(r.width),Math.round(r.height),false);camera.aspect=r.width/r.height;camera.updateProjectionMatrix();renderer.render(scene,camera);};
    cap2dLiveDice.resize=resize;resize();
    if(window.ResizeObserver){const ro=new ResizeObserver(resize);ro.observe(stage);cap2dLiveDice.ro=ro;}
    if(!cap2dDiceResizeBound){window.addEventListener("resize",resize,{passive:true});cap2dDiceResizeBound=true;}
    return cap2dLiveDice;
  }catch(_){return null;}
}
function cap2dRenderLiveDice(a,b){const live=cap2dEnsureLiveDice();if(!live)return false;[a,b].forEach(function(v,i){live.dice[i].quaternion.copy(cap3dDiceQuat(v,new live.T.Quaternion(),i?-.78:.78));});live.resize();return true;}
function cap2dLoadLiveDice(){if(cap2dLiveDice)return Promise.resolve(cap2dLiveDice);return cap3dEnsureThree().then(function(){return cap2dEnsureLiveDice();}).catch(function(){return null;});}
function cap2dRollLiveDice(a,b,duration,onComplete){
  const live=cap2dEnsureLiveDice();if(!live)return false;
  const T=live.T,targets=[cap3dDiceQuat(a,new T.Quaternion(),.78),cap3dDiceQuat(b,new T.Quaternion(),-.78)],start=performance.now(),base=live.dice.map(d=>d.quaternion.clone());
  // Roll continuously from each current pose to its result. Full turns fade
  // out with the same easing as the orientation change, so there is no phase
  // boundary where the die can jump, stop, or appear to restart.
  const turns=[[-3,2,-1],[3,2,1]];
  const frame=now=>{
    if(!cap2dLiveDice||cap2dLiveDice!==live)return;
    const p=Math.min(1,(now-start)/duration),ease=p*p*(3-2*p),fade=1-ease;
    live.dice.forEach(function(mesh,i){
      const spin=new T.Quaternion().setFromEuler(new T.Euler(turns[i][0]*Math.PI*2*fade,turns[i][1]*Math.PI*2*fade,turns[i][2]*Math.PI*2*fade));
      mesh.quaternion.copy(base[i]).slerp(targets[i],ease).multiply(spin);
    });
    if(p<1){live.renderer.render(live.scene,live.camera);requestAnimationFrame(frame);}
    else{live.dice.forEach((mesh,i)=>mesh.quaternion.copy(targets[i]));live.renderer.render(live.scene,live.camera);onComplete?.();}
  };
  requestAnimationFrame(frame);return true;
}
function cap3dPipTexture(v){
  const cv=document.createElement("canvas");cv.width=128;cv.height=128;
  const ctx=cv.getContext("2d");
  // White die face with solid dark pips, matching the 2D dice.
  ctx.fillStyle="#b9b3a6";ctx.fillRect(0,0,128,128);
  const face=function(){ctx.beginPath();if(ctx.roundRect)ctx.roundRect(6,6,116,116,26);else ctx.rect(6,6,116,116);};
  const body=ctx.createLinearGradient(0,0,128,128);
  body.addColorStop(0,"#ffffff");body.addColorStop(.55,"#f7f7f9");body.addColorStop(1,"#e7e8ec");
  ctx.fillStyle=body;face();ctx.fill();
  const shade=ctx.createRadialGradient(46,34,6,64,64,96);
  shade.addColorStop(0,"rgba(255,255,255,.9)");shade.addColorStop(.55,"rgba(255,255,255,.12)");shade.addColorStop(1,"rgba(70,74,92,.20)");
  ctx.fillStyle=shade;face();ctx.fill();
  ctx.lineWidth=3;ctx.strokeStyle="rgba(255,255,255,.75)";face();ctx.stroke();
  ctx.save();ctx.clip();ctx.translate(3,3);ctx.lineWidth=4;ctx.strokeStyle="rgba(96,101,126,.28)";face();ctx.stroke();ctx.restore();
  const P={1:[[64,64]],2:[[38,38],[90,90]],3:[[38,38],[64,64],[90,90]],4:[[38,38],[90,38],[38,90],[90,90]],5:[[38,38],[90,38],[64,64],[38,90],[90,90]],6:[[38,34],[90,34],[38,64],[90,64],[38,94],[90,94]]}[v]||[[64,64]];
  P.forEach(function(p){
    ctx.fillStyle="#202938";ctx.beginPath();ctx.arc(p[0],p[1],9,0,Math.PI*2);ctx.fill();
  });
  const tex=new window.THREE.CanvasTexture(cv);tex.anisotropy=4;
  if(window.THREE.SRGBColorSpace&&("colorSpace" in tex))tex.colorSpace=window.THREE.SRGBColorSpace;
  else tex.encoding=window.THREE.sRGBEncoding;
  return tex;
}
/* Which value is painted on which face of the die.
   BoxGeometry material order is [+X,-X,+Y,-Y,+Z,-Z], so this maps the pip
   texture index to a world direction. It is the single source of truth: the
   die is built from it and the resting orientation is solved from it, so the
   two can never disagree. Opposite faces sum to 7, as on a real die. */
const cap3dDiceFaceTable=[3,4,2,5,1,6];
const cap3dDiceFaceNormal=[
  [1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]
];
/* Rotation that stands the face showing `v` up, so the result is readable
   from above once the die settles.

   This used to be a hand-written Euler angle per value, and it was wrong for
   four of the six: 1 and 3 were swapped, 4 and 6 were swapped, and only 2 and
   5 stood up correctly. The angles read as plausible in a debugger, which is
   exactly why the bug survived. Solving it from the face table removes the
   class of mistake entirely, and a new face or a reordered table can no
   longer desync the picture from the number. */
function cap3dDiceQuat(v,out,yaw){
  const THREE=window.THREE;
  const want=Math.max(1,Math.min(6,Math.round(Number(v)||1)));
  const idx=cap3dDiceFaceTable.indexOf(want);
  const n=cap3dDiceFaceNormal[idx<0?0:idx];
  out=out||new THREE.Quaternion();
  out.setFromUnitVectors(new THREE.Vector3(n[0],n[1],n[2]),new THREE.Vector3(0,1,0));
  // Any spin about world up is still a legal resting orientation, since the
  // body is a cube. A different one per roll keeps two identical results from
  // landing in a visibly cloned pose.
  // premultiply, not multiply: the yaw has to be applied in world space, i.e.
  // AFTER the face has been stood up. Applied on the right it rotates the die
  // about up first and the face-up solve then lands on a different normal,
  // which leaves the die tipped over instead of flat.
  if(yaw)out.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),yaw));
  return out;
}
function cap3dInit(){
  if(cap3d.ready||!window.THREE||!window.THREE.Scene)return cap3d.ready;
  const THREE=window.THREE;
  const wrap=document.getElementById("cap3dWrap"),canvas=document.getElementById("cap3dCanvas");
  if(!wrap||!canvas)return false;
  const renderer=new THREE.WebGLRenderer({canvas:canvas,antialias:true});
  renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,2));
  renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  if(THREE.SRGBColorSpace&&("outputColorSpace" in renderer))renderer.outputColorSpace=THREE.SRGBColorSpace;
  else renderer.outputEncoding=THREE.sRGBEncoding;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
  const scene=new THREE.Scene();scene.background=new THREE.Color(0x04070d);scene.fog=new THREE.Fog(0x04070d,70,130);
  /* Orthographic, and that is a deliberate choice rather than a leftover.

     Isometric projection IS orthographic - the two are the same idea - and this
     is a board game, where the thing you are reading is a grid of named tiles
     with prices on them. Under perspective the far corner shrinks, the far row
     of tiles turns away and its labels compress, and the board stops reading as
     a board you can count squares on. Depth here comes from what an ortho view
     still gives fully: the tilt shows the near side walls and the board's
     0.83 of thickness, the lights and shadows are perspective-free, and the
     tokens occlude correctly.

     The frustum is NOT left at the -8..8 here - cap3dApplyFrustum owns it and
     derives it from the real projected bounds of the board (see cap3dFitCamera).
     These numbers only have to be valid enough for one frame before that runs. */
  const camera=new THREE.OrthographicCamera(-8,8,8,-8,0.1,400);
  /* Orbit distance does not affect an orthographic camera's framing at all -
     only near/far care - so this is NOT a "move the camera closer" knob. It is
     60 for one real reason: the scene fog starts at 70. The board spans about
     9 units of depth either side of the target, so at 60 it occupies roughly
     51..69 and sits entirely in front of the fog. Pushing the orbit out - 90
     reads like it should be safe for an ortho camera - silently fogs the whole
     board 33% toward the background and washes the navy tiles out.

     Kept clear of the plinth at every tilt too: tPhi is clamped 0.35..1.25, and
     near is 0.1. */
  cap3d.renderer=renderer;cap3d.scene=scene;cap3d.camera=camera;
  cap3d.raycaster=new THREE.Raycaster();cap3d.pointerNDC=new THREE.Vector2();cap3d.tmpV=new THREE.Vector3();
  cap3d.cam.target=new THREE.Vector3(0,0.15,0);
  const hemi=new THREE.HemisphereLight(0x8aa0c0,0x0b0e14,0.75);scene.add(hemi);
  const dir=new THREE.DirectionalLight(0xfff1d6,1.15);
  dir.position.set(7,13,5);dir.castShadow=true;
  dir.shadow.mapSize.set(2048,2048);dir.shadow.camera.left=-9;dir.shadow.camera.right=9;dir.shadow.camera.top=9;dir.shadow.camera.bottom=-9;dir.shadow.camera.far=40;dir.shadow.bias=-0.0004;
  scene.add(dir);
  scene.add(new THREE.AmbientLight(0x33415c,0.5));
  const fill=new THREE.DirectionalLight(0x6f86b8,0.35);fill.position.set(-6,7,-6);scene.add(fill);
  const gold=new THREE.PointLight(0xf4c95d,0.55,20);gold.position.set(0,4.5,0);scene.add(gold);
  const tableCv=document.createElement("canvas");tableCv.width=512;tableCv.height=512;
  const tctx=tableCv.getContext("2d");
  const tgrd=tctx.createRadialGradient(256,256,20,256,256,256);
  tgrd.addColorStop(0,"#0b1322");tgrd.addColorStop(0.12,"#070c15");tgrd.addColorStop(0.3,"#04070d");tgrd.addColorStop(1,"#04070d");
  tctx.fillStyle=tgrd;tctx.fillRect(0,0,512,512);
  const tableTex=new THREE.CanvasTexture(tableCv);tableTex.encoding=THREE.sRGBEncoding;
  const ground=new THREE.Mesh(new THREE.PlaneGeometry(200,200),new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.95,metalness:0,map:tableTex}));
  ground.rotation.x=-Math.PI/2;ground.position.y=-0.85;ground.receiveShadow=true;scene.add(ground);
  const baseSideMat=new THREE.MeshStandardMaterial({color:0x182233,roughness:0.6,metalness:0.3});
  const baseTopMat=new THREE.MeshStandardMaterial({color:0x0d1521,roughness:0.7,metalness:0.2});
  const baseBotMat=new THREE.MeshStandardMaterial({color:0x05080d,roughness:0.9,metalness:0.1});
  const base=new THREE.Mesh(new THREE.BoxGeometry(11.9,0.7,11.9),[baseSideMat,baseSideMat,baseTopMat,baseBotMat,baseSideMat,baseSideMat]);
  base.position.y=-0.38;base.receiveShadow=true;base.castShadow=true;scene.add(base);
  const trim=new THREE.Mesh(new THREE.BoxGeometry(12.06,0.1,12.06),new THREE.MeshStandardMaterial({color:0x8a6f2f,roughness:0.35,metalness:0.8,emissive:0x2a2008}));
  trim.position.y=-0.06;scene.add(trim);
  const plinth=new THREE.Mesh(new THREE.BoxGeometry(12.5,0.1,12.5),new THREE.MeshStandardMaterial({color:0x05080d,roughness:0.9,metalness:0.1}));
  plinth.position.y=-0.78;plinth.receiveShadow=true;plinth.castShadow=true;scene.add(plinth);
  try{
    const bb=new THREE.Box3().setFromObject(base);
    bb.getCenter(cap3d.cam.target);cap3d.cam.target.y=0.1;
    /* The real world-space bounds of everything that must stay on screen: the
       gold trim and the plinth for the footprint (the plinth is the widest),
       and the tiles, houses and tokens above the base so the framing never
       crops a player's head or a hotel off the top of a tile.
       This box is what cap3dFitCamera projects, which is why it has to be the
       true bounds and not a diagonal shortcut. */
    bb.union(new THREE.Box3().setFromObject(trim));
    bb.union(new THREE.Box3().setFromObject(plinth));
    bb.max.y=Math.max(bb.max.y,0.62);
    cap3d.boardBox=bb;
  }catch(_){}
  const plazaCv=document.createElement("canvas");plazaCv.width=512;plazaCv.height=512;
  const px=plazaCv.getContext("2d");
  const grd=px.createRadialGradient(256,220,40,256,256,300);
  grd.addColorStop(0,"#1c2940");grd.addColorStop(0.6,"#111a28");grd.addColorStop(1,"#0a111c");
  px.fillStyle=grd;px.fillRect(0,0,512,512);
  px.strokeStyle="rgba(244,201,93,.5)";px.lineWidth=6;px.strokeRect(26,26,460,460);
  px.fillStyle="#f4c95d";px.textAlign="center";px.font="900 64px Inter,system-ui,sans-serif";
  px.fillText("CAPITAL",256,250);
  px.fillStyle="#8d99aa";px.font="700 24px Inter,system-ui,sans-serif";
  px.fillText("BUILD YOUR EMPIRE",256,292);
  const plazaTex=new THREE.CanvasTexture(plazaCv);plazaTex.anisotropy=8;plazaTex.encoding=THREE.sRGBEncoding;
  const plaza=new THREE.Mesh(new THREE.BoxGeometry(8.15,0.22,8.15),new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.7,metalness:0.15,map:plazaTex}));
  plaza.position.y=-0.1;plaza.receiveShadow=true;scene.add(plaza);
  const tileGeo=new THREE.BoxGeometry(0.96,0.3,0.96);
  const stripGeo=new THREE.BoxGeometry(0.96,0.1,0.2);
  const ringGeo=new THREE.TorusGeometry(0.34,0.035,10,40);
  const coverGeo=new THREE.PlaneGeometry(0.9,0.9);
  const houseBaseGeo=new THREE.BoxGeometry(0.16,0.12,0.15);
  const houseRoofGeo=new THREE.ConeGeometry(0.13,0.1,4);
  const hotelGeo=new THREE.BoxGeometry(0.34,0.3,0.24);
  const hotelRoofGeo=new THREE.BoxGeometry(0.38,0.06,0.28);
  TILES.forEach(function(t){
    const p=cap3dBoardXZ(t.id);
    const g=new THREE.Group();g.position.set(p.x,0,p.z);
    /* 512, not 256. A tile is ~84px on screen at the default framing and ~170px
       at full zoom-in, but it is also being read at a 30deg rake, where every
       pixel is a blend of several texels. 256 was visibly soft there, and there
       was no headroom left for larger type. 40 tiles at 512 is ~56MB with
       mipmaps, which is a fair price for the board being the main screen.
       Anisotropy now comes from the device rather than a hardcoded 8. */
    const topCv=document.createElement("canvas");topCv.width=CAP3D_TILE_TEX;topCv.height=CAP3D_TILE_TEX;
    const topCtx=topCv.getContext("2d");
    const tex=new THREE.CanvasTexture(topCv);
    tex.anisotropy=Math.min(16,cap3dMaxAnisotropy());
    tex.encoding=THREE.sRGBEncoding;
    const sideMat=new THREE.MeshStandardMaterial({color:0x1a2536,roughness:0.6,metalness:0.25});
    const topMat=new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.55,metalness:0.2,map:tex});
    const botMat=new THREE.MeshStandardMaterial({color:0x0b1220,roughness:0.8,metalness:0.1});
    const mesh=new THREE.Mesh(tileGeo,[sideMat,sideMat,topMat,botMat,sideMat,sideMat]);
    mesh.position.y=0;mesh.castShadow=true;mesh.receiveShadow=true;mesh.userData.tileId=t.id;
    g.add(mesh);
    let strip=null;
    if(t.type==="prop"){strip=new THREE.Mesh(stripGeo,new THREE.MeshStandardMaterial({color:GROUP_UI[t.group]||"#7183ff",roughness:0.4,metalness:0.3,emissive:(GROUP_UI[t.group]||"#7183ff"),emissiveIntensity:0.12}));strip.position.set(0,0.18,-0.36);g.add(strip);}
    // Monopoly marker: a gold crown ring around the whole tile. Only ever
    // visible when this tile's group is fully owned by one player.
    const crown=new THREE.Mesh(new THREE.TorusGeometry(0.4,0.028,10,44),new THREE.MeshStandardMaterial({color:0xf4c95d,emissive:0xf4c95d,emissiveIntensity:0.85,roughness:0.32,metalness:0.7}));
    crown.rotation.x=-Math.PI/2;crown.position.y=0.185;crown.visible=false;g.add(crown);
    // Monopoly pad: raises the tile so a completed group is visible even from
    // a low camera angle where the ring sits edge-on.
    const pad=new THREE.Mesh(new THREE.BoxGeometry(0.86,0.07,0.86),new THREE.MeshStandardMaterial({color:0xf4c95d,emissive:0x6b5417,emissiveIntensity:0.4,roughness:0.4,metalness:0.55}));
    pad.position.y=0.165;pad.visible=false;pad.receiveShadow=true;g.add(pad);
    const ring=new THREE.Mesh(ringGeo,new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.35,metalness:0.4,emissive:0xffffff,emissiveIntensity:0.25}));
    ring.rotation.x=-Math.PI/2;ring.position.y=0.17;ring.visible=false;g.add(ring);
    const cover=new THREE.Mesh(coverGeo,new THREE.MeshStandardMaterial({color:0x39465c,roughness:0.9,metalness:0,transparent:true,opacity:0.55}));
    cover.rotation.x=-Math.PI/2;cover.position.y=0.165;cover.visible=false;g.add(cover);
    const houses=[];
    for(let k=0;k<4;k++){const hg=new THREE.Group();
      const hb=new THREE.Mesh(houseBaseGeo,new THREE.MeshStandardMaterial({color:0x2fbf71,roughness:0.5,metalness:0.15}));hb.castShadow=true;hg.add(hb);
      const hr=new THREE.Mesh(houseRoofGeo,new THREE.MeshStandardMaterial({color:0x27a35f,roughness:0.5,metalness:0.15}));hr.position.y=0.11;hr.rotation.y=Math.PI/4;hg.add(hr);
      hg.visible=false;g.add(hg);houses.push(hg);}
    const hotel=new THREE.Group();
    const hb2=new THREE.Mesh(hotelGeo,new THREE.MeshStandardMaterial({color:0xe15a6b,roughness:0.45,metalness:0.2}));hb2.castShadow=true;hotel.add(hb2);
    const hr2=new THREE.Mesh(hotelRoofGeo,new THREE.MeshStandardMaterial({color:0xf4c95d,roughness:0.35,metalness:0.6}));hr2.position.y=0.18;hotel.add(hr2);
    hotel.visible=false;g.add(hotel);
    scene.add(g);
    cap3d.hitMeshes.push(mesh);
    cap3d.tiles.set(t.id,{group:g,mesh:mesh,ring:ring,cover:cover,houses:houses,hotel:hotel,crown:crown,pad:pad,cv:topCv,ctx:topCtx,tex:tex,built:0});
    cap3dTileTopTexture(t);
  });
  for(let i=0;i<8;i++){
    const grp=new THREE.Group();
    const baseM=new THREE.Mesh(new THREE.CylinderGeometry(0.16,0.19,0.075,24),new THREE.MeshStandardMaterial({color:0x111722,roughness:0.4,metalness:0.5}));
    baseM.position.y=0.0375;baseM.castShadow=true;grp.add(baseM);
    const bodyM=new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.135,0.32,24),new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.32,metalness:0.12}));
    bodyM.position.y=0.24;bodyM.castShadow=true;grp.add(bodyM);
    const headM=new THREE.Mesh(new THREE.SphereGeometry(0.1,24,18),new THREE.MeshStandardMaterial({color:0xf5f7fb,roughness:0.35,metalness:0.05}));
    headM.position.y=0.48;headM.castShadow=true;grp.add(headM);
    const capM=new THREE.Mesh(new THREE.SphereGeometry(0.078,20,14,0,Math.PI*2,0,Math.PI*0.55),new THREE.MeshStandardMaterial({color:0xffffff,roughness:0.35,metalness:0.1}));
    capM.position.y=0.51;grp.add(capM);
    const glow=new THREE.Mesh(new THREE.TorusGeometry(0.23,0.03,10,36),new THREE.MeshStandardMaterial({color:0xf4c95d,emissive:0xf4c95d,emissiveIntensity:0.9,roughness:0.4,metalness:0.2}));
    glow.rotation.x=-Math.PI/2;glow.position.y=0.03;glow.visible=false;grp.add(glow);
    const labCv=document.createElement("canvas");labCv.width=96;labCv.height=96;
    const labTex=new THREE.CanvasTexture(labCv);labTex.encoding=THREE.sRGBEncoding;
    const spr=new THREE.Sprite(new THREE.SpriteMaterial({map:labTex,transparent:true,depthTest:false}));
    spr.scale.set(0.46,0.46,1);spr.position.y=0.86;grp.add(spr);
    grp.visible=false;scene.add(grp);
    cap3d.tokens.set(i,{group:grp,body:bodyM,cap:capM,glow:glow,labCv:labCv,labTex:labTex,vis:{x:0,z:0,init:false}});
  }
  const faceTex=[3,4,2,5,1,6].map(cap3dPipTexture);
  /* Dice: two per-die material sets (so each can flash on its own impact),
     plus a flat ring on the board that fires on every bounce. The face
     textures come from cap3dDiceFaceTable, the same table the resting
     orientation is solved from, so the picture can never disagree with the
     number. */
  /* Rounded-corner dice matching the 2D face art. three.js r152 does not ship
     RoundedBoxGeometry in the min bundle, so a small vertex pass pulls the
     corners toward a rounded-box surface; normals are recomputed after. */
  const dieSize=0.58;
  const diceGeo=cap3dDieGeo(dieSize);
  const impactGeo=new THREE.RingGeometry(dieSize*0.78,dieSize*0.98,40);
  for(let d=0;d<2;d++){
    const mats=faceTex.map(function(tx){
    return new THREE.MeshPhysicalMaterial({color:0xffffff,roughness:0.56,metalness:0,clearcoat:0,clearcoatRoughness:0.8,envMapIntensity:0,emissive:0x000000,map:tx});
    });
    const m=new THREE.Mesh(diceGeo,mats);
    m.castShadow=true;m.visible=false;scene.add(m);
    const ring=new THREE.Mesh(impactGeo,new THREE.MeshBasicMaterial({color:0xf6d365,transparent:true,opacity:0,side:THREE.DoubleSide,depthWrite:false}));
    ring.rotation.x=-Math.PI/2;ring.visible=false;scene.add(ring);
    cap3d.dice.push({
      mesh:m,mats:mats,ring:ring,
      target:new THREE.Quaternion(),
      rest:new THREE.Vector3(d===0?-0.42:0.42,dieSize/2+0.012,-0.25),
      // throw state
      mode:"idle",t0:0,rollDur:1.5,wasRolling:false,tumble:new THREE.Vector3(0.4,1,0.25).normalize(),
      tumbleRate:0,tumbleAng:0,startQ:new THREE.Quaternion(),throwFrom:new THREE.Vector3(),
      landFrom:new THREE.Vector3(),landQ:new THREE.Quaternion(),landSettleQ:new THREE.Quaternion(),landSettling:false,landP:0,
      squashT:9,squashS:0,ringT:9,ringS:0,flashT:9,flashS:0
    });
  }
  /* The total, standing over the board as real geometry rather than a sprite.
     A sprite is a billboard: it is always flat and faces the camera dead on,
     which reads as a sticker pasted over the scene no matter how good the
     artwork is. Building the digits out of capsules instead means they catch
     the scene's own light, cast a shadow, and show their sides as the camera
     swings around the board. */
  const digitMat=new THREE.MeshStandardMaterial({color:0xf6d365,roughness:0.24,metalness:0.9,emissive:0xf6d365,emissiveIntensity:0.22});
  const sumGroup=new THREE.Group();
  sumGroup.position.set(0,2.35,-0.25);
  sumGroup.visible=false;
  scene.add(sumGroup);
  /* No backing plate and no cast shadow behind the total.
     Both were added to keep the gold readable, and both were reported as a
     dark smear beside the number: the halo was a gradient rather than an even
     backdrop, and the capsules cast a real shadow that the key light threw to
     one side, so it sat next to the digits rather than behind them. The
     digits are emissive gold over an already dark board and read fine without
     either. The digit geometry, size, position, gold colour and metal
     material are untouched; only the dark shapes around them are gone. */
  cap3d.digitMat=digitMat;
  cap3d.sumGroup=sumGroup;
  cap3d.digitCache=new Map();
  cap3d.sumT=9;
  // No roll has happened yet, so the board must not show a total.
  cap3d.sumHasValue=false;
  cap3dBindControls();
  cap3dResize();
  cap3dFitCamera(true);
  try{
    cap3d.ro=new ResizeObserver(function(){cap3dResize();});
    cap3d.ro.observe(wrap);
  }catch(_){}
  window.addEventListener("resize",cap3dResize);
  cap3d.ready=true;
  cap3dSync(true);
  return true;
}
/* How much of the viewport the board is allowed to fill on whichever axis binds.

   This is not "the board should be 94% of the screen" - it is "the board takes
   94% of the tighter of the two axes", because a square board seen from an
   isometric angle is a WIDE diamond (about 1.56:1) and almost no viewport is
   that shape. On a canvas narrower than 1.56:1 the width runs out first, so the
   board ends up filling 94% of the width and whatever height that leaves; on a
   wide one the height runs out first and it fills 94% of the height. Either way
   it is as large as it can be without cropping a corner, which is the most a
   fixed board at a fixed angle can ever be. */
const CAP3D_VIEW_FILL=0.94;
/* The camera basis for an orbit at (theta, phi), using the same convention as
   cap3dLoop: the eye sits at target + dist*(sin(phi)cos(theta), cos(phi),
   sin(phi)sin(theta)) and looks back at the target. Returned as plain arrays so
   the fit can do its own arithmetic without allocating a Vector3 per corner,
   eight times, on every resize. */
function cap3dCamBasis(theta,phi){
  const sp=Math.sin(phi),cp=Math.cos(phi);
  const f=[-sp*Math.cos(theta),-cp,-sp*Math.sin(theta)];      // forward, target -> eye is -f
  // right = normalise(cross(forward, worldUp)) with worldUp = (0,1,0), which is
  // (-f.z, 0, f.x); its length is sin(phi), never zero for a clamped phi.
  const rl=Math.hypot(-f[2],f[0])||1;
  const r=[-f[2]/rl,0,f[0]/rl];
  // up = cross(right, forward), right is unit so no re-normalise needed
  const u=[r[1]*f[2]-r[2]*f[1],r[2]*f[0]-r[0]*f[2],r[0]*f[1]-r[1]*f[0]];
  return {f:f,r:r,u:u};
}
/* One clamp for the frustum half-height, shared by the fit and by both zoom
   gestures. The three call sites each had their own literal, and the zoom ones
   capped at 24 while the fit allowed 26 - so on a narrow viewport the fit could
   produce a frame the wheel could not even reach, and zooming out from a fitted
   frame silently cropped a corner. The floor sits well under anything the fit
   can ask for, so it never binds on a fitted frame; the ceiling has to clear
   the fit, so both live in one place. */
function cap3dClampHalfH(v){
  const n=Number(v);
  if(!isFinite(n)||n<=0)return 4.2;
  return Math.min(30,Math.max(4.2,n));
}
/* Size the frustum so the whole board sits inside it with a margin.

   The old version of this was the whole reason the board looked like it was
   floating in a void. It measured the board as a circle of radius "diag" and
   then used that SAME number as the frustum's HALF-HEIGHT:

       const need = Math.max(ey/FILL, ex/FILL);   // ex is a width!
       hh = need;

   The horizontal extent was being compared against the vertical half-height and
   then applied to it, and the width was never divided by the aspect ratio at
   all. On a 16:9 viewport that asked for a half-height of 10.5 world units when
   the board only needs 6.3 - so the board was drawn at 47% of the width and
   roughly half the height, with a field of empty background around it.

   The fix is to do what any camera fit has to do: measure the board in the
   camera's own axes, then choose the single half-height that satisfies BOTH
   constraints given the real aspect ratio.

   For an orthographic camera the projected size does not depend on distance, so
   this is exact rather than an approximation - eight corners in, one number
   out, and the result is correct for any orbit angle and any viewport shape. */
function cap3dFitCamera(snap){
  if(!cap3d.camera||!cap3d.boardBox)return;
  const bb=cap3d.boardBox;
  const phi=Math.min(1.25,Math.max(0.35,cap3d.cam.tPhi||CAP3D_ISO_PHI));
  const B=cap3dCamBasis(cap3d.cam.tTheta||0,phi);
  const t=cap3d.cam.target;
  let hw=0,hh=0;
  for(let i=0;i<8;i++){
    const x=i&1?bb.max.x:bb.min.x;
    const y=i&2?bb.max.y:bb.min.y;
    const z=i&4?bb.max.z:bb.min.z;
    // Corner relative to the point the camera orbits: target.
    const vx=x-t.x,vy=y-t.y,vz=z-t.z;
    const px=vx*B.r[0]+vy*B.r[1]+vz*B.r[2];
    const py=vx*B.u[0]+vy*B.u[1]+vz*B.u[2];
    if(Math.abs(px)>hw)hw=Math.abs(px);
    if(Math.abs(py)>hh)hh=Math.abs(py);
  }
  const w=cap3d.vw||0,h=cap3d.vh||0;
  const aspect=h>0?w/h:1.6;
  /* half-width is halfH*aspect, so needing hw of width means needing
     hw/aspect of height. Whichever constraint is larger decides the frame. */
  const need=Math.max(hh,hw/Math.max(0.2,aspect))/CAP3D_VIEW_FILL;
  const halfH=cap3dClampHalfH(need);
  cap3d.tHalfH=halfH;
  /* Remember what this fit was for, so the render loop can tell whether the
     orbit has moved since and re-fit (rather than re-fitting every frame). */
  cap3d._fitTheta=cap3d.cam.tTheta;cap3d._fitPhi=phi;
  if(snap){cap3d.halfH=halfH;cap3dApplyFrustum();}
}
function cap3dApplyFrustum(){
  if(!cap3d.camera)return;
  const w=cap3d.vw||50,h=cap3d.vh||50;
  const aspect=h>0?w/h:1,hh=cap3d.halfH||14;
  const key=w+"x"+h+"|"+hh.toFixed(4);
  if(key===cap3d._frustumKey)return;
  cap3d._frustumKey=key;
  /* Symmetric about the target, so the board lands dead centre in the canvas -
     and the canvas IS the game viewport, so it is centred in the viewport.

     This used to subtract a HUD offset from top and bottom to push the board up
     out from under the floating control panel. That panel moved out of #cap3dHud
     and into the right-hand column some time ago (see the CSS comment there),
     which left the guard in cap3dResize always reading zero - so the offset was
     dead weight. Worse, an asymmetric frustum is not something cap3dFitCamera
     accounted for: the fit sized for the full height and then the frustum slid,
     so on any layout where the offset HAD been live the board would sit off
     centre and off screen. With nothing over the canvas, centred is correct and
     the fit is finally allowed to mean what it says. */
  cap3d.camera.left=-hh*aspect;cap3d.camera.right=hh*aspect;
  cap3d.camera.top=hh;cap3d.camera.bottom=-hh;
  cap3d.camera.updateProjectionMatrix();
}
function cap3dResize(){
  if(!cap3d.renderer||!cap3d.camera)return;
  const wrap=document.getElementById("cap3dWrap"),canvas=document.getElementById("cap3dCanvas");
  if(!wrap||!canvas)return;
  const w=Math.max(50,wrap.clientWidth),h=Math.max(50,wrap.clientHeight);
  cap3d.renderer.setSize(w,h,false);
  cap3d.vw=w;cap3d.vh=h;
  /* Re-fit on every resize. The board is a fixed size in world units and the
     viewport is not, so this is the only thing keeping it filling the frame
     instead of shrinking on a big monitor or overflowing on a small one.
     ResizeObserver plus the window listener both funnel here, and this is also
     reached from cap3dShow/ResizeObserver when the 3D view is first switched on,
     so the first frame the player sees is already fitted. */
  if(!cap3d.userZoom)cap3dFitCamera(false);
  cap3dApplyFrustum();
}
function cap3dBindControls(){
  if(cap3d.bound||!cap3d.renderer)return;cap3d.bound=true;
  const canvas=document.getElementById("cap3dCanvas");
  const pts=new Map();
  const reduced=window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  canvas.addEventListener("contextmenu",function(e){e.preventDefault();});
  canvas.addEventListener("pointerdown",function(e){
    try{canvas.setPointerCapture(e.pointerId);}catch(_){}
    pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pts.size===1)cap3d.drag={x:e.clientX,y:e.clientY,t:Date.now(),moved:false,btn:e.button};
    if(pts.size===2){const a=Array.from(pts.values());cap3d.pinch=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);}
  });
  canvas.addEventListener("pointermove",function(e){
    if(pts.has(e.pointerId))pts.set(e.pointerId,{x:e.clientX,y:e.clientY});
    if(pts.size===2){
      const a=Array.from(pts.values());
      const d=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);
      if(cap3d.pinch>0){cap3d.tHalfH=cap3dClampHalfH(cap3d.tHalfH*(cap3d.pinch/Math.max(1,d)));cap3d.userZoom=true;}
      cap3d.pinch=d;return;
    }
    if(cap3d.drag&&pts.size===1){
      const dx=e.clientX-cap3d.drag.x,dy=e.clientY-cap3d.drag.y;
      if(Math.abs(e.clientX-cap3d.drag.x)+Math.abs(e.clientY-cap3d.drag.y)>4)cap3d.drag.moved=true;
      if(cap3d.drag.moved){
        cap3d.cam.tTheta-=dx*0.005;
        cap3d.cam.tPhi=Math.min(1.25,Math.max(0.35,cap3d.cam.tPhi-dy*0.004));
        cap3d.drag.x=e.clientX;cap3d.drag.y=e.clientY;
      }
      return;
    }
    if(!e.buttons)cap3dHover(e);
  });
  const up=function(e){
    pts.delete(e.pointerId);
    if(pts.size<2)cap3d.pinch=0;
    if(cap3d.drag&&pts.size===0){
      const quick=Date.now()-cap3d.drag.t<600;
      if(!cap3d.drag.moved&&quick)cap3dClick(e);
      cap3d.drag=null;
    }
  };
  canvas.addEventListener("pointerup",up);
  canvas.addEventListener("pointercancel",up);
  canvas.addEventListener("pointerleave",function(){try{if(cap3d.hoverEntry&&cap3d.hoverEntry.entry){cap3d.hoverEntry.entry.group.position.y=0;cap3d.hoverEntry.entry.mesh.material[2].emissive.setHex(0x000000);}}catch(_){}cap3d.hoverEntry=null;cap3d.hovered=-1;});
  canvas.addEventListener("wheel",function(e){e.preventDefault();cap3d.tHalfH=cap3dClampHalfH(cap3d.tHalfH*(1+e.deltaY*0.001));cap3d.userZoom=true;},{passive:false});
}
function cap3dHover(e){
  if(!cap3d.ready||boardView!=="3d")return;
  try{
    const r=cap3d.renderer.domElement.getBoundingClientRect();
    cap3d.pointerNDC.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);
    cap3d.raycaster.setFromCamera(cap3d.pointerNDC,cap3d.camera);
    const hits=cap3d.raycaster.intersectObjects(cap3d.hitMeshes,false);
    const rawId=hits.length?Number(hits[0].object.userData.tileId):-1;
    const hitTile=Number.isInteger(rawId)?TILES[rawId]:null;
    const id=hitTile&&["prop","station","util"].includes(hitTile.type)?rawId:-1;
    const prev=cap3d.hoverEntry;
    if(id!==(prev?prev.id:-1)){
      try{if(prev&&prev.entry){prev.entry.group.position.y=0;prev.entry.mesh.material[2].emissive.setHex(0x000000);}}catch(_){}
      cap3d.hoverEntry=null;
      cap3d.hovered=id;
      cap3d.renderer.domElement.style.cursor=id>=0?"pointer":"grab";
      if(id>=0){const entry=cap3d.tiles.get(Number(id));if(entry){try{entry.group.position.y=0.05;entry.mesh.material[2].emissive.setHex(0x22344f);}catch(_){}cap3d.hoverEntry={id:id,entry:entry};}}
    }
  }catch(_){}
}
function cap3dClick(e){
  if(!cap3d.ready||boardView!=="3d")return;
  try{
    const r=cap3d.renderer.domElement.getBoundingClientRect();
    cap3d.pointerNDC.set(((e.clientX-r.left)/r.width)*2-1,-((e.clientY-r.top)/r.height)*2+1);
    cap3d.raycaster.setFromCamera(cap3d.pointerNDC,cap3d.camera);
    const hits=cap3d.raycaster.intersectObjects(cap3d.hitMeshes,false);
    if(!hits.length)return;
    const id=Number(hits[0].object.userData.tileId);
    if(!Number.isInteger(id))return;
    const tile=TILES[id];
    if(!tile||!["prop","station","util"].includes(tile.type))return;
    openPropertyModal(id);
  }catch(_){}
}
// Compute group ownership once per visual state update, not per frame/tile.
function cap3dMonopolySet(){
  const groups=new Map();
  for(const t of TILES){
    if(t.type!=="prop")continue;
    let g=groups.get(t.group);
    if(!g){g={need:0,owned:new Map()};groups.set(t.group,g);}
    g.need++;
    if(t.owner!=null)g.owned.set(t.owner,(g.owned.get(t.owner)||0)+1);
  }
  const set=new Set();
  // Group names are Map keys; values carry ownership counts.
  for(const name of groups.keys()){
    const g=groups.get(name);
    if(g.need<1)continue;
    for(const counted of g.owned){if(counted[1]===g.need)set.add(counted[0]+"|"+name);}
  }
  return set;
}
function cap3dTileSig(t,monopoly){
  // Monopoly status is part of the signature: a group can complete or break
  // (trading away the last tile) without owner/houses changing.
  const mono=t.type==="prop"&&t.owner!=null&&monopoly.has(t.owner+"|"+t.group)?1:0;
  return (t.owner==null?"-":t.owner)+"|"+(t.houses||0)+"|"+(t.hotel?1:0)+"|"+(t.mortgaged?1:0)+"|"+mono+"|"+lang;
}
function cap3dSync(force){
  if(!cap3d.ready||!cap3d.scene)return;
  if(!force&&!boardVisualDirty)return;
  boardVisualDirty=false;
  const THREE=window.THREE;
  const monopoly=cap3dMonopolySet();
  TILES.forEach(function(t){
    const entry=cap3d.tiles.get(t.id);if(!entry)return;
    const sig=cap3dTileSig(t,monopoly);
    // A forced resync (view switch, 3D start) must not replay growth for a
    // skyline that is already standing. Clearing the marker below makes the
    // first sync of the new pass take the "stand up at full size" branch.
    if(force)entry.built=null;
    if(force||cap3d.lastTileSig.get(t.id)!==sig){
      cap3d.lastTileSig.set(t.id,sig);
      try{cap3dTileTopTexture(t);}catch(_){}
      const owner=(t.owner!=null&&players[t.owner]&&!players[t.owner].bankrupt)?players[t.owner]:null;
      entry.ring.visible=!!owner;
      if(owner)entry.ring.material.color.set(owner.color||"#f4c95d");
      entry.cover.visible=!!t.mortgaged;
      // Monopoly state drives the crown + pad. A group can be completed by a
      // purchase or by a trade, and broken by trading the last tile away, so
      // this is recomputed from live state every time the signature changes.
      const mono=(t.type==="prop"&&t.owner!=null&&!owner?.bankrupt&&monopoly.has(t.owner+"|"+t.group))||false;
      if(entry.crown)entry.crown.visible=mono;
      if(entry.pad)entry.pad.visible=mono;
      const lvl=t.type==="prop"?((t.hotel)?5:Math.min(4,t.houses||0)):0;
      const p=cap3dBoardXZ(t.id);
      const ox=p.x!==0?p.x/Math.max(0.001,Math.hypot(p.x,p.z)):0;
      const oz=p.z!==0?p.z/Math.max(0.001,Math.hypot(p.x,p.z)):0;
      const tx=oz!==0?oz:1,tz=ox!==0?-ox:0;
      entry.houses.forEach(function(hg,k){
        const on=lvl>=1&&lvl<=4&&k<lvl;
        hg.visible=on;
        if(on)hg.position.set(ox*0.3+tx*(k-1.5)*0.19,0.24,oz*0.3+tz*(k-1.5)*0.19);
      });
      entry.hotel.visible=(lvl===5);
      if(lvl===5)entry.hotel.position.set(ox*0.28,0.32,oz*0.28);
      // Compare against the level whose buildings have finished appearing.
      // Anything else (a monopoly completing, a trade elsewhere) must not
      // disturb a grow that is already running, so the only trigger is a
      // strictly higher level than the one last settled.
      if(lvl>entry.built){
        cap3dGrowStart(entry,lvl);
        entry.built=lvl;
      }else if(lvl<entry.built){
        // Buildings were sold or mortgaged. Cancel any running grow so a
        // half-scaled house cannot survive, and let the next build animate.
        entry.grow=null;entry.built=lvl;cap3dGrowSettle(entry);
      }else if(entry.built==null){
        // First sync for this tile, or a forced resync: stand the skyline up
        // at full size without replaying the animation.
        entry.built=lvl;entry.grow=null;cap3dGrowSettle(entry);
      }
    }
  });
  const counts=new Map();
  const posAlive=new Map();
  players.forEach(function(pl){if(pl&&!pl.bankrupt)posAlive.set(pl.pos,(posAlive.get(pl.pos)||0)+1);});
  players.forEach(function(pl){
    if(!pl)return;
    let slot=cap3d.tokens.get(pl.id);
    if(!slot)return;
    const aliveP=!pl.bankrupt;
    slot.group.visible=aliveP&&players.length>0;
    if(!aliveP)return;
    const col=pl.color||"#f4c95d";
    if(slot._col!==col){slot._col=col;try{slot.body.material.color.set(col);slot.cap.material.color.set(col);}catch(_){}}
    const key=String(playerLabel(pl))+"|"+(pl.color||"");
    if(force||cap3d.lastTokSig.get(pl.id)!==key){
      cap3d.lastTokSig.set(pl.id,key);
      try{
        const ctx=slot.labCv.getContext("2d");
        ctx.clearRect(0,0,96,96);
        ctx.beginPath();ctx.arc(48,48,40,0,Math.PI*2);
        ctx.fillStyle=pl.color||"#f4c95d";ctx.fill();
        ctx.lineWidth=5;ctx.strokeStyle="#fff";ctx.stroke();
        ctx.fillStyle="#0b0e14";ctx.textAlign="center";ctx.textBaseline="middle";ctx.font="800 44px Inter,system-ui,sans-serif";
        ctx.fillText(String(playerLabel(pl)).trim().charAt(0).toUpperCase()||"?",48,51);
        slot.labTex.needsUpdate=true;
      }catch(_){}
    }
    const idx=counts.get(pl.pos)||0;counts.set(pl.pos,idx+1);
    const totalHere=posAlive.get(pl.pos)||1;
    const ang=(totalHere<=1)?0:(idx/totalHere)*Math.PI*2;
    const rad=totalHere<=1?0:0.23;
    const base=cap3dBoardXZ(((Number(pl.pos)||0)%40+40)%40);
    const tx2=base.x+Math.cos(ang)*rad,tz2=base.z+Math.sin(ang)*rad;
    const v=slot.vis;
    if(force||!v.init){v.x=tx2;v.z=tz2;v.init=true;slot.group.position.set(tx2,0.15,tz2);}
    v.tx=tx2;v.tz=tz2;
    slot.glow.visible=(players[turn]===pl&&state!==STATES.GAME_OVER);
  });
  cap3d.tokens.forEach(function(slot,id){
    const pl=players.find(function(q){return q&&q.id===id;});
    if(!pl)slot.group.visible=false;
  });
  /* The dice targets follow the rolled values. The resting yaw is derived
     from the roll number rather than stored, so it is stable while the result
     is on screen and still different between two identical rolls.

     lastDice starts as [1,1] purely as a placeholder, and lastRollTotal is 0
     until a roll has actually resolved. Without that check the standing
     total was built from the placeholder on load and the board opened showing
     a confident "2" that nobody had rolled. */
  // During the roll, show the pending result on the 3D board so its face-up
  // settle can happen inside the same shared roll window as the 2D dice.
  const diceValues=state===STATES.ROLLING&&pendingRoll?[pendingRoll.d1,pendingRoll.d2]:lastDice;
  const hasRolled=Number(lastRollTotal)>0||!!(state===STATES.ROLLING&&pendingRoll);
  if(!hasRolled){
    cap3d.prevDiceKey=null;cap3d.prevDiceVals=null;
    cap3dDiceSumDraw(true);
    cap3d.dice.forEach(function(d){
      d.mesh.position.copy(d.rest);
      d.mesh.quaternion.copy(d.target);
    });
    return;
  }
  const dk=diceValues[0]+"+"+diceValues[1]+"|"+state;
  if(force||dk!==cap3d.prevDiceKey){
    const rolled=diceValues[0]+"+"+diceValues[1]!==cap3d.prevDiceVals;
    if(rolled||force){
      cap3d.rollSeq=(cap3d.rollSeq||0)+1;
      cap3dDiceSumDraw(false);
      cap3d.sumT=0;
    }
    cap3d.prevDiceKey=dk;
    cap3d.prevDiceVals=diceValues[0]+"+"+diceValues[1];
    const seq=cap3d.rollSeq||1;
    cap3d.dice.forEach(function(d,i){
      const v=Math.max(1,Math.min(6,Number(diceValues[i])||1));
      // Golden-ratio spread over the roll number: the two dice never share a
      // pose, and consecutive rolls are not related to each other.
      const yaw=((seq*0.6180339887+i*0.5)%1)*Math.PI*2;
      d.target.copy(cap3dDiceQuat(v,null,yaw));
    });
  }
}
/* Digit shapes as polylines in a unit box, y up. Each entry is a list of
   strokes, each stroke a list of points. Curves are approximated by short
   segments and the capsules at the joints overlap, so a corner reads as
   round rather than as a kink. This is a display face, not a typeface: it
   only has to be unambiguous from across the table. */
const cap3dDigitStrokes={
  "0":[[[0.5,0.94],[0.7,0.9],[0.79,0.72],[0.79,0.28],[0.7,0.1],[0.5,0.06],[0.3,0.1],[0.21,0.28],[0.21,0.72],[0.3,0.9],[0.5,0.94]]],
  "1":[[[0.5,0.06],[0.5,0.94]],[[0.29,0.74],[0.5,0.94]]],
  "2":[[[0.22,0.78],[0.29,0.91],[0.47,0.95],[0.66,0.91],[0.76,0.77],[0.71,0.59],[0.5,0.4],[0.22,0.08],[0.81,0.08]]],
  "3":[[[0.24,0.86],[0.45,0.95],[0.67,0.91],[0.77,0.77],[0.65,0.6],[0.45,0.53],[0.7,0.47],[0.8,0.3],[0.73,0.12],[0.5,0.05],[0.26,0.13]]],
  "4":[[[0.67,0.06],[0.67,0.94]],[[0.67,0.94],[0.2,0.35]],[[0.2,0.35],[0.87,0.35]]],
  "5":[[[0.76,0.92],[0.28,0.92]],[[0.28,0.92],[0.24,0.57]],[[0.24,0.57],[0.5,0.63],[0.72,0.55],[0.8,0.34],[0.72,0.12],[0.46,0.05],[0.24,0.15]]],
  "6":[[[0.72,0.9],[0.44,0.95],[0.26,0.74],[0.2,0.4],[0.3,0.12],[0.56,0.05],[0.76,0.2],[0.74,0.44],[0.52,0.56],[0.3,0.48],[0.2,0.3]]],
  "7":[[[0.2,0.92],[0.8,0.92],[0.42,0.06]],[[0.34,0.5],[0.63,0.5]]],
  "8":[[[0.5,0.52],[0.31,0.6],[0.27,0.78],[0.41,0.9],[0.59,0.9],[0.73,0.78],[0.69,0.6],[0.5,0.52],[0.26,0.42],[0.22,0.24],[0.4,0.08],[0.6,0.08],[0.78,0.24],[0.74,0.42],[0.5,0.52]]],
  "9":[[[0.28,0.1],[0.56,0.05],[0.74,0.26],[0.8,0.6],[0.7,0.88],[0.44,0.95],[0.24,0.8],[0.26,0.56],[0.48,0.44],[0.7,0.52],[0.8,0.7]]]
};
function cap3dDigit(ch,h){
  const THREE=window.THREE;
  const strokes=cap3dDigitStrokes[ch];
  if(!strokes)return null;
  const key=ch+"|"+h;
  let proto=cap3d.digitCache&&cap3d.digitCache.get(key);
  if(!proto){
    const g=new THREE.Group();
    const r=h*0.072;
    strokes.forEach(function(poly){
      for(let i=0;i<poly.length-1;i++){
        const a=poly[i],b=poly[i+1];
        const dx=(b[0]-a[0])*h,dy=(b[1]-a[1])*h;
        const len=Math.hypot(dx,dy);
        if(len<1e-5)continue;
        const cap=new THREE.Mesh(new THREE.CapsuleGeometry(r,len,4,10),cap3d.digitMat);
        cap.position.set((a[0]+b[0])/2*h,(a[1]+b[1])/2*h,0);
        // A capsule is built along +Y, so rotate +Y onto the stroke direction.
        cap.rotation.z=Math.atan2(dy,dx)-Math.PI/2;
        // No shadow. The key light is at (7,13,5), so a cast shadow landed
        // beside the number rather than behind it, and read as a dark smear
        // against the board. The digits still receive the same light and
        // material, so the gold and the metal are unchanged.
        cap.castShadow=false;
        g.add(cap);
      }
    });
    proto=g;
    if(cap3d.digitCache)cap3d.digitCache.set(key,proto);
  }
  // clone() shares geometry and material, so repeat digits cost nothing.
  return proto.clone(true);
}
/* Rebuilds the standing total. Called only when the rolled values change, so
   the geometry work happens once per roll.

   `cleared` is for the no-roll-yet state: nothing has been thrown, so the
   board shows no number at all rather than a total invented from the [1,1]
   placeholder. */
function cap3dDiceSumDraw(cleared){
  const grp=cap3d.sumGroup;
  if(!grp)return;
  // The group now holds only digits, the backing plate having been removed.
  // This used to keep children[0] and was correct while that was the plate;
  // leaving the first digit behind would duplicate it on every roll.
  while(grp.children.length)grp.remove(grp.children[grp.children.length-1]);
  if(cleared){cap3d.sumHasValue=false;return;}
  const a=Math.max(1,Math.min(6,Number(lastDice[0])||1));
  const b=Math.max(1,Math.min(6,Number(lastDice[1])||1));
  const s=String(a+b);
  cap3d.sumHasValue=true;
  const h=0.62,gap=h*0.8;
  const width=(s.length-1)*gap;
  for(let i=0;i<s.length;i++){
    const d=cap3dDigit(s.charAt(i),h);
    if(!d)continue;
    d.position.x=i*gap-width/2;
    grp.add(d);
  }
}
// 3D movement uses the visibility-safe walk clock shared with 2D.
function cap3dMoverTarget(p,tileId){
  const base=cap3dBoardXZ(((Number(tileId)||0)%40+40)%40);
  try{
    const pi=players.findIndex(function(q){return q&&q.id===p.id;});
    const occ=players.filter(function(q){return q&&!q.bankrupt&&q.id!==p.id&&q.pos===tileId;});
    const total=occ.length+1;
    if(total<=1)return {x:base.x,z:base.z};
    const idx=occ.filter(function(q){return players.indexOf(q)<(pi<0?9999:pi);}).length;
    const ang=(idx/total)*Math.PI*2;
    return {x:base.x+Math.cos(ang)*0.23,z:base.z+Math.sin(ang)*0.23};
  }catch(_){return {x:base.x,z:base.z};}
}
function cap3dCanAnimateMove(p){
  try{return boardView==="3d"&&cap3d.ready&&cap3d.scene&&cap3d.tokens.get(p.id)&&cap3d.tokens.get(p.id).group;}catch(_){return false;}
}
function cap3dAnimateMove3D(p,fromPos,moveSteps,finalPos,localRun){
  return new Promise(function(resolve){
    let settled=false;
    const done=function(){
      if(settled)return;settled=true;
      try{const s=cap3d.tokens.get(p.id);if(s)s.animating=false;}catch(_){}
      resolve();
    };
    try{
      const slot=cap3d.tokens.get(p.id);
      const reduced=cap3dReducedMotion;
      if(!slot||!slot.group||!slot.vis){done();return;}
      slot.group.visible=true;
      const finishAt=cap3dMoverTarget(p,finalPos);
      if(reduced||!(moveSteps>0)){
        slot.vis.x=finishAt.x;slot.vis.z=finishAt.z;slot.vis.tx=finishAt.x;slot.vis.tz=finishAt.z;slot.vis.init=true;
        slot.group.position.set(finishAt.x,0.15,finishAt.z);
        done();return;
      }
      const path=[];for(let k=1;k<=moveSteps;k++)path.push((fromPos+k)%40);
      // Shared with the 2D walker, so a move takes the same wall-clock time in
      // both views. This used to be a second, hand-copied copy of the formula.
      const total=tokenWalkDuration(moveSteps);
      const cur=slot.vis;
      if(!cur.init){const b=cap3dBoardXZ(fromPos);cur.x=b.x;cur.z=b.z;cur.init=true;}
      cur.tx=finishAt.x;cur.tz=finishAt.z;
      slot.animating=true;
      // Waypoints: current visual pos -> each tile center -> exact sync slot.
      const nodes=[{x:cur.x,z:cur.z}];
      path.forEach(function(id,i){
        const c=i===path.length-1?finishAt:cap3dBoardXZ(id);
        nodes.push({x:c.x,z:c.z});
      });
      // Arc-length table: constant travel speed along the whole polyline,
      // so velocity never drops to zero mid-path (no stops between tiles).
      const cum=[0];
      for(let s=1;s<nodes.length;s++)cum.push(cum[s-1]+Math.hypot(nodes[s].x-nodes[s-1].x,nodes[s].z-nodes[s-1].z));
      const L=cum[cum.length-1];
      if(!(L>1e-6)){
        try{slot.group.position.set(finishAt.x,0.15,finishAt.z);}catch(_){}
        cur.x=finishAt.x;cur.z=finishAt.z;done();return;
      }
      const t0=performance.now();
      const easeG=function(t){return t<0.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;};
      const frame=function(now){
        if(runId!==localRun){done();return;}
        const el=Math.max(0,now-t0);
        const g=Math.min(1,el/total);
        const d=easeG(g)*L;
        let si=0;
        while(si<cum.length-2&&cum[si+1]<d)si++;
        const segLen=Math.max(1e-6,cum[si+1]-cum[si]);
        const f=Math.min(1,Math.max(0,(d-cum[si])/segLen));
        const ax=nodes[si].x,az=nodes[si].z,bx=nodes[si+1].x,bz=nodes[si+1].z;
        const x=ax+(bx-ax)*f,z=az+(bz-az)*f;
        cur.x=x;cur.z=z;
        // Glide: constant board-surface height for the whole journey.
        // No hop, no bounce, no Y reset at intermediate waypoints.
        try{slot.group.position.set(x,0.15,z);}catch(_){}
        if(g>=1){
          try{slot.group.position.set(finishAt.x,0.15,finishAt.z);}catch(_){}
          cur.x=finishAt.x;cur.z=finishAt.z;done();return;
        }
       scheduleWalkFrame(frame);
      };
      scheduleWalkFrame(frame);
    }catch(_){done();}
  });
}
