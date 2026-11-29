"use strict";
/* ---------- 3D dice throw ----------
   The old throw was a hover: the die floated above the board on a sine wave
   and spun on its own axes, then slerped to its resting face. It never left
   the board, never landed, and nothing happened at the moment of contact,
   which is the only moment a die throw is actually about.

   This runs a real trajectory in three beats:
     throw  a hand-off from high and behind, arcing down onto the board
     land   impact, squash, then two bounces with decaying height
     settle the last bounce resolves smoothly onto the exact face-up
            orientation without overshooting and snapping back

   Impact is where the juice lives, so it is worth naming: a flat ring
   expands on the board, the die squashes and wobbles back with a damped
   spring, and its faces flash warm. Each beat gets weaker, so the die
   appears to come to rest under its own weight rather than stopping dead.

   Everything is renderer-only and additive. The rolled values, the turn
   state and the game continuation are read, never written. */
const cap3dDiceThrowDur=0.62,cap3dDiceLandDur=0.95;
function capDiceRollDuration(){return isFast()?750:1500;}
// easeInOutCubic, the same curve the 3D piece walk uses, so a throw and a
// walk do not read as two different clocks.
function cap3dDiceEase(t){
  t=Math.max(0,Math.min(1,t));
  return t<0.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
}
// easeOutBack: overshoots slightly past 1, so the number arrives with a kick.
function cap3dDicePop(t){
  t=Math.max(0,Math.min(1,t));
  const c=1.70158*0.55;
  return 1+(c+1)*Math.pow(t-1,3)+c*Math.pow(t-1,2);
}
/* How strongly the dice are lit by a live double streak. Rises quickly and
   holds, then falls away when the streak ends. Kept in one place so the
   streak cast and the landing flash cannot fight over the same emissive. */
function cap3dDiceStreakGlow(ts){
  const live=players.some(p=>p&&!p.bankrupt&&(Number(p.doubles)||0)>0);
  const target=live?0.16:0;
  const cur=cap3d.doubleGlow||0;
  const next=cur+(target-cur)*(live?0.25:0.06);
  cap3d.doubleGlow=next;
  return next;
}
function cap3dDiceTick(ts,dt,reduced,rolling){
  if(!cap3d.scene||!cap3d.dice.length)return;
  // Keep the actual 3D dice visible on the board while the shared roll control
  // stays in the upper-left HUD. The smaller HUD dice mirror the board result.
  const show=players.length>0;
  // While a double streak is live the dice hold a gold cast, so the pair
  // reads as "these are matching" from across the board without having to
  // lean in and look. Fades out as soon as the streak ends.
  const streak=rolling?0:cap3dDiceStreakGlow(ts);
  cap3d.dice.forEach(function(d,i){
    d.mesh.visible=show;
    if(d.ring)d.ring.visible=d.ring.visible&&show;
    if(!show)return;
    if(d.mats&&!reduced){
      for(let m=0;m<d.mats.length;m++){
        const e=d.mats[m].emissive;
        if(e&&e.setRGB)e.setRGB(streak,streak*0.82,streak*0.42);
      }
    }

    // Reduced motion: no trajectory, no squash, no ring. The result is
    // simply already face up, which is the one thing that must never be lost.
    if(reduced){
      d.mesh.position.copy(d.rest);
      d.mesh.quaternion.copy(d.target);
      d.mesh.scale.set(1,1,1);
      if(d.ring){d.ring.visible=false;d.ring.material.opacity=0;}
      return;
    }

    if(rolling){
      if(!d.wasRolling){
        // A fresh roll. Start the die up and behind the board, from the side
        // the camera tends to sit on, so the throw reads as coming from the
        // player's hand rather than dropping in from nowhere.
        // lastP must reset too: impact detection compares it against the
        // crossing, and a stale value from the previous throw would either
        // skip the first impact or fire it late.
        d.wasRolling=true;d.t0=ts;d.rollDur=capDiceRollDuration()/1000;d.tumbleAng=0;d.mode="throw";d.lastP=undefined;d.landInRoll=false;
        d.tumble.set(d===cap3d.dice[0]?0.55:-0.5,1,d.rest.z>0?-0.35:0.4).normalize();
        d.tumbleRate=16+3*i+Math.random()*4;
        d.startQ.copy(d.mesh.quaternion);
        d.throwFrom.set(d.rest.x*2.2,2.45,d.rest.z*2.2+1.15);
        d.ring.visible=false;d.ring.material.opacity=0;
      }
      const el=(ts-d.t0)/1000;
      const totalDur=d.rollDur||capDiceRollDuration()/1000;
      const throwDur=Math.min(cap3dDiceThrowDur,totalDur*0.55);
      const landDur=Math.max(0.08,Math.min(cap3dDiceLandDur,totalDur-throwDur));
      if(el<throwDur){
        const u=el/throwDur;
        const e=cap3dDiceEase(u);
        // Arc: eased horizontally, parabola vertically, so the die accelerates
        // out of the hand and drops the last of the way under gravity.
        d.mesh.position.set(
          d.throwFrom.x+(d.rest.x-d.throwFrom.x)*e,
          d.rest.y+(d.throwFrom.y-d.rest.y)*(1-e)+Math.sin(Math.PI*u)*0.75,
          d.throwFrom.z+(d.rest.z-d.throwFrom.z)*e
        );
      }else{
        // Spend the remainder of the shared roll window settling onto the
        // known result, so 2D and 3D finish together without an extra pause.
        if(!d.landInRoll){
          d.landInRoll=true;d.landFrom.copy(d.mesh.position);d.landQ.copy(d.mesh.quaternion);
          d.landTumbleAng=0;d.landSettling=false;d.landP=0;d.squashT=9;d.lastP=undefined;
        }
        d.landP=Math.min(1,(el-throwDur)/landDur);
        cap3dDiceLand(d,dt);
        return;
      }
      d.tumbleAng+=dt*d.tumbleRate;
      d.mesh.quaternion.setFromAxisAngle(d.tumble,d.tumbleAng).multiply(d.startQ);
      d.mesh.scale.set(1,1,1);
      return;
    }

    // Not rolling: land. Captured once, on the frame the roll ends, so the
    // die settles from wherever the throw actually left it.
    if(d.wasRolling){
      d.wasRolling=false;
      if(d.landInRoll){
        d.landInRoll=false;d.mode="idle";d.mesh.position.copy(d.rest);d.mesh.quaternion.copy(d.target);d.mesh.scale.set(1,1,1);
        return;
      }
      d.t0=ts;d.landP=0;d.squashT=9;
      d.landFrom.copy(d.mesh.position);
      d.landQ.copy(d.mesh.quaternion);
      // Landing continues from the just-rendered pose. Do not carry the
      // throw's accumulated tumble angle into the local landing spin: adding
      // it again here doubled the rotation at this handoff.
      d.landTumbleAng=0;
      d.landSettling=false;
    }
    if(d.mode==="idle"){
      d.mesh.position.copy(d.rest);
      d.mesh.quaternion.slerp(d.target,Math.min(1,dt*3.4));
      d.mesh.scale.set(1,1,1);
      return;
    }
    d.landP=Math.min(1,(ts-d.t0)/(cap3dDiceLandDur*1000));
    cap3dDiceLand(d,dt);
  });
  cap3dDiceSumTick(dt,reduced);
}
/* The land phase, as a function of elapsed time.
   p      0.00-0.22  the last of the drop, under gravity
         0.22-0.52  first bounce, and the squash on the way down
         0.52-0.74  second bounce, weaker
         0.74-1.00  at rest, easing onto the rolled face
   Every boundary is an impact, and each one fires the ring, the squash and
   the flash with a strength that decays along with the bounce. */
function cap3dDiceLand(d,dt){
  const p=d.landP;
  const IMP=[[0.22,1],[0.52,0.5],[0.74,0.22]];
  let y=0;
  if(p<0.22){
    const u=p/0.22;
    y=(d.landFrom.y-d.rest.y)*(1-u*u);
  }else if(p<0.52){
    y=Math.sin(Math.PI*(p-0.22)/0.3)*0.34;
  }else if(p<0.74){
    y=Math.sin(Math.PI*(p-0.52)/0.22)*0.14;
  }
  d.mesh.position.set(
    d.landFrom.x+(d.rest.x-d.landFrom.x)*Math.min(1,p/0.22),
    d.rest.y+y,
    d.landFrom.z+(d.rest.z-d.landFrom.z)*Math.min(1,p/0.22)
  );

  // Orientation: spin down from the captured landing pose, then interpolate
  // from one fixed settle pose to the result. Avoid a >1 slerp factor: that
  // overshot the face-up pose and snapped back on the following idle frame.
  if(p<0.4){
    d.landTumbleAng+=dt*d.tumbleRate*0.5;
    d.mesh.quaternion.setFromAxisAngle(d.tumble,d.landTumbleAng).multiply(d.landQ);
  }else{
    if(!d.landSettling){d.landSettling=true;d.landSettleQ.copy(d.mesh.quaternion);}
    const u=cap3dDiceEase((p-0.4)/0.6);
    d.mesh.quaternion.copy(d.landSettleQ).slerp(d.target,u);
  }

  // Impact handling.
  for(let k=0;k<IMP.length;k++){
    if(d.lastP!==undefined&&d.lastP<IMP[k][0]&&p>=IMP[k][0]){
      d.squashT=0;d.squashS=IMP[k][1];
      d.ringT=0;d.ringS=IMP[k][1];
      d.flashT=0;d.flashS=IMP[k][1];
      d.ring.position.set(d.rest.x,0.012,d.rest.z);
      d.ring.visible=true;
    }
  }
  d.lastP=p;

  // Damped squash: the die flattens on contact, then wobbles upright.
  d.squashT+=dt;
  if(d.squashT<0.5){
    const e=Math.exp(-d.squashT*11)*Math.cos(d.squashT*26)*d.squashS;
    d.mesh.scale.set(1+e*0.26,1-e*0.34,1+e*0.26);
  }else if(d.mesh.scale.y!==1){
    d.mesh.scale.set(1,1,1);
  }

  // Ring: expands and fades on the board under the die.
  if(d.ring.visible){
    d.ringT+=dt;
    const u=d.ringT/0.5;
    if(u>=1){d.ring.visible=false;d.ring.material.opacity=0;}
    else{
      const s=0.5+u*1.9*d.ringS;
      d.ring.scale.set(s,s,1);
      d.ring.material.opacity=(1-u)*(1-u)*0.8*d.ringS;
    }
  }

  // Warm flash on the faces, only on the strongest impact. It adds to the
  // double-streak cast rather than replacing it, so landing during a streak
  // is brighter than either on its own instead of the streak being cancelled.
  const base=cap3d.doubleGlow||0;
  if(d.flashS>0){
    d.flashT+=dt;
    const u=d.flashT/0.3;
    if(u>=1)d.flashS=0;
    else{
      const e=(1-u)*(1-u)*d.flashS*0.28;
      for(let m=0;m<d.mats.length;m++)d.mats[m].emissive.setRGB(Math.min(0.4,base+e),Math.min(0.4,base*0.82+e*0.86),Math.min(0.4,base*0.42+e*0.5));
    }
  }

  if(p>=1)d.mode="idle";
}
/* The standing total: it turns to face the camera around the vertical axis,
   so it is readable from every angle but still shows its sides and catches
   the scene's light like a solid object rather than a sticker. */
function cap3dDiceSumTick(dt,reduced){
  const grp=cap3d.sumGroup;
  if(!grp||!players.length||!cap3d.sumHasValue){if(grp)grp.visible=false;return;}
  grp.visible=true;
  // Cylindrical billboard: keep it upright, swing only the yaw.
  try{
    const cam=cap3d.camera;
    if(cam)grp.rotation.y=Math.atan2(cam.position.x-grp.position.x,cam.position.z-grp.position.z);
  }catch(_){}
  if(reduced){grp.scale.set(1,1,1);return;}
  cap3d.sumT+=dt;
  if(cap3d.sumT<0.4){
    const u=cap3dDicePop(cap3d.sumT/0.4);
    grp.scale.set(u,u,u);
  }else{
    // A slow breath, so the number keeps a little life without pulsing.
    const s=1+Math.sin(cap3d.sumT*2)*0.015;
    grp.scale.set(s,s,s);
  }
}
