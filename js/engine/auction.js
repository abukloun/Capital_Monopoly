"use strict";

/* ---------- Smart AI for live auctions ---------- */
const AUCTION_STEP = 10;
/* An auction runs for auctionSeconds(); bots answer after a fraction of that
   (see auctionScheduleBotReaction). */
let activeAuction = null;
let mpPendingCard = null;

function botAuctionReserve(bot){
  if(!bot)return 0;
  const person=botPersonality(bot);
  // Keep a meaningful cash cushion for rent / chance / movement after the auction.
  // Personality reserves remain respected, but the reserve also scales with the
  // normal $1500 starting bankroll.
  return Math.max(Number(person.reserve)||0,225)+botDifficultyTune().reserveExtra;
}

function botAuctionValue(bot,t){
  if(!bot||!t)return 0;
  const base=Math.max(0,Number(t.price)||0);
  let value=Math.max(base,botPropertyValue(bot,t))*botDifficultyTune().valueMult;

  if(t.type==="prop"){
    const group=groupTiles(t);
    const owned=groupOwnedBy(bot.id,t);
    const missing=Math.max(0,group.length-owned);

    // Make the "last piece of a monopoly" substantially more valuable.
    if(missing===1){
      value=Math.max(value,base*2.65);
      if(group.length===2)value=Math.max(value,base*2.9);
    }else if(missing===2){
      value=Math.max(value,base*2.05);
    }else if(owned>0){
      value=Math.max(value,base*1.35);
    }else{
      value=Math.max(value,base*1.05);
    }

    // If the human is one property away from a monopoly, bots may pay more
    // to deny it — but only while their safety reserve remains intact.
    if(humanMonopolyThreat(t))value=Math.max(value,base*2.15);
  }else if(t.type==="station"){
    const ownedStations=TILES.filter(x=>x.type==="station"&&x.owner===bot.id).length;
    value=Math.max(value,base*(ownedStations>=2?2.35:ownedStations>=1?1.75:1.25));
  }else if(t.type==="util"){
    const ownedUtils=TILES.filter(x=>x.type==="util"&&x.owner===bot.id).length;
    value=Math.max(value,base*(ownedUtils>=1?1.7:1.15));
  }

  // Personality affects willingness to fight, not whether the bot can afford it.
  const mult={
    ANNA:.92, MARK:1.08, IRINA:1.06, OLEG:.90,
    ELENA:.82, TIMUR:1.04, SOFIA:1.10, VICTOR:1.02
  }[bot.personality]||1;

  return Math.round(value*mult);
}

function botAuctionMaxBid(bot,t){
  if(!bot||bot.human||bot.bankrupt||!t)return 0;

  const reserve=botAuctionReserve(bot);
  const available=Math.floor(bot.money-reserve);
  if(available<AUCTION_STEP)return 0; // Fold immediately when the safety budget is gone.

  const value=botAuctionValue(bot,t);
  const price=Math.max(0,Number(t.price)||0);

  // A bot never spends above its valuation or its safe cash ceiling.
  let ceiling=Math.min(value,available);

  // Conservative personalities leave extra room; aggressive personalities
  // can spend closer to their valuation.
  const styleCap={
    ANNA:.94, MARK:1.08, IRINA:1.04, OLEG:.90,
    ELENA:.88, TIMUR:1.03, SOFIA:1.10, VICTOR:1.02
  }[bot.personality]||1;

  ceiling=Math.min(ceiling,Math.round(value*styleCap));

  // Do not bid just because the field is cheap. Bots with no strategic reason
  // to own it should often leave the auction untouched.
  const strategicGap=t.type==="prop"?groupMissingFor(bot.id,t):0;
  const ownsGroup=t.type==="prop"&&groupOwnedBy(bot.id,t)>0;
  const isMonopolyCloser=t.type==="prop"&&strategicGap===1;
  const isDenyingHuman=t.type==="prop"&&humanMonopolyThreat(t);

  if(!isMonopolyCloser&&!ownsGroup&&!isDenyingHuman&&value<price*1.12)return 0;
  if(bot.personality==="ELENA"&&value<price*1.18)return 0;
  if(bot.personality==="OLEG"&&value<price*1.10&&!ownsGroup)return 0;

  // Never allow the ceiling to consume the safety reserve.
  ceiling=Math.min(ceiling,available);

  return Math.max(0,Math.floor(ceiling/AUCTION_STEP)*AUCTION_STEP);
}

function auctionLogBid(p,amount){
  log(`${playerLabel(p)} bids $${amount}.`);
}

function auctionCancelTimers(a){
  if(!a)return;
  if(a.clockFrame){cancelWalkFrame(a.clockFrame);a.clockFrame=null;}
  a.botTimers.forEach(id=>clearTimeout(id));
  a.botTimers.clear();
  a.rafIds.forEach(id=>cancelAnimationFrame(id));
  a.rafIds.clear();
}

function tIsFree(t){
  return !!t&&t.owner==null;
}

function auctionResetTimer(a){
  a.endsAt=performance.now()+auctionSeconds()*1000;
  a.lastBidAt=performance.now();
  // Bumped on every reset and published with the auction. The bar has to know a
  // bid landed rather than infer it from the clock jumping: a guest re-bases its
  // own endsAt from every snapshot, so "the bar went up" is network jitter about
  // as often as it is a bid, and inferring it flashes at nothing. A counter is
  // carried over the wire instead, which is exact and costs one number.
  a.clockSeq=(Number(a.clockSeq)||0)+1;
}

function auctionFinish(a){
  if(mp.active&&!mp.host)return;
  if(!a||a.closed)return;
  a.closed=true;
  auctionCancelTimers(a);
  activeAuction=null;

  const winner=a.highestBidder!=null?players[a.highestBidder]:null;
  const price=Math.max(0,Math.floor(a.currentBid));
  clearModal();

  if(winner&&!winner.bankrupt&&price>=AUCTION_STEP&&tIsFree(a.tile)){
    // The winning bid is already committed, so the winner owes it whether or not
    // the cash is in hand. requirePayment takes the same road as rent: the
    // player finds the money or goes bankrupt, and the tile only changes hands
    // once the price is actually covered.
    requirePayment(winner,price,null,`Auction · ${tileLabel(a.tile)}`,settled=>{
      if(settled){
        a.tile.owner=winner.id;
        SFX.coin();
        log(`Auction: ${playerLabel(winner)} won "${tileLabel(a.tile)}" for $${price}.`);
        showPropertyAcquiredFx(winner,a.tile);
        toast(`${playerLabel(winner)} wins ${tileLabel(a.tile)} for $${price}`,"good");
      }else{
        log(`The auction for «${tileLabel(a.tile)}» collapsed — the winner could not pay.`);
        toast("The auction ended without a winner");
      }
      renderPlayers();renderTokens();
      if(mp.active&&mp.host)mpRealtimeEvent("AUCTION_FINISHED",{tileId:a.tile.id,winnerIndex:winner?.id??null,winnerPlayerId:winner?.mpClientId||null,price});
      saveGame();
      completeTileAction(a.turnPlayer);
    },{kind:"auction",tileId:a.tile.id,turnPlayerId:a.turnPlayer.id});
    return;
  }
  log(`The auction for "${tileLabel(a.tile)}" ended without bids — the property remains free.`);
  toast("The auction ended without a winner");
  renderPlayers();
  renderTokens();
  if(mp.active&&mp.host)mpRealtimeEvent("AUCTION_FINISHED",{tileId:a.tile.id,winnerIndex:winner?.id??null,winnerPlayerId:winner?.mpClientId||null,price});
  saveGame();
  completeTileAction(a.turnPlayer);
}

/* ---------- The auction clock ----------
   The bar is the timer and is driven by rAF so it drains smoothly. A new bid
   eases the bar back to full over AUCTION_CLOCK_REFILL_MS instead of jumping;
   the tween aims at the live target, so it ends exactly where the clock is. */

const AUCTION_CLOCK_REFILL_MS=420;
/* Where the bar is drawn from, and how it got there. seq is the last clock
   reset this screen has seen - comparing it against the auction's own clockSeq
   is what decides a refill, on the host and on a guest alike. */
const auctionClock={pct:1,from:1,at:-1e9,seq:0};

function auctionClockTotal(){return auctionSeconds()*1000;}

/* The guest's auction clock: a rAF loop so the bar moves every frame. The
   host owns the result, so the guest loop only paints and ends with the dialog. */
function mpStopAuctionClock(){
  const id=mp.auctionTimer;
  if(!id)return;
  if(mp.auctionClockIsRaf)cancelAnimationFrame(id);else clearInterval(id);
  mp.auctionTimer=null;mp.auctionClockIsRaf=false;
}
function mpEnsureAuctionClock(){
  if(mp.auctionTimer)return;
  const tick=()=>{
    mp.auctionTimer=null;
    if(!mp.active||mp.host||!activeAuction||activeAuction.closed||modalKind!=="auction")return;
    auctionPaintTimer(activeAuction,performance.now());
    mp.auctionTimer=requestAnimationFrame(tick);
  };
  mp.auctionClockIsRaf=true;mp.auctionTimer=requestAnimationFrame(tick);
}

/* A new auction starts with a full bar. Called when the dialog is built, which
   for the host is createLiveAuction -> renderAuction and for a guest is the
   snapshot that opens the dialog, so both get here without a special case.
   Seeded from the auction's own sequence, so the first painted frame is not
   mistaken for a refill of the auction that ran before it. */
function auctionClockHardReset(a){
  auctionClock.pct=1;auctionClock.from=1;auctionClock.at=-1e9;
  auctionClock.seq=a?(Number(a.clockSeq)||0):0;
  const bar=document.getElementById("auctionClock");
  if(bar)bar.classList.remove("hit","danger");
  const fill=document.getElementById("auctionClockFill");
  if(fill)fill.style.transform="scaleX(1)";
}

/* Paints the clock and returns what is left, in ms. The CALLER decides whether
   running out means anything: the host settles the auction, a guest just lets
   the bar reach empty and waits to be told, because the host owns the result. */
function auctionPaintTimer(a,now){
  const total=auctionClockTotal();
  const left=Math.max(0,(a.endsAt||now)-now);
  const target=total>0?Math.min(1,left/total):0;

  const bar=document.getElementById("auctionClock");
  const fill=document.getElementById("auctionClockFill");
  const timerEl=document.getElementById("auctionTimer");

  // clockSeq moves when a bid re-arms the clock. That, and not a jump in the
  // bar, is what starts a refill: see auctionResetTimer for why the bar can't be
  // trusted to tell the two apart on a client.
  if((Number(a.clockSeq)||0)!==auctionClock.seq){
    auctionClock.seq=Number(a.clockSeq)||0;
    auctionClock.from=auctionClock.pct;
    auctionClock.at=now;
    if(bar){
      // Remove, reflow, re-add. Two bids inside the window have to give the
      // pulse their own, rather than the second one inheriting the first.
      bar.classList.remove("hit");
      void bar.offsetWidth;
      bar.classList.add("hit");
    }
  }
  auctionClock.pct=target;

  const since=now-auctionClock.at;
  const refilling=since<AUCTION_CLOCK_REFILL_MS;
  if(bar&&!refilling&&bar.classList.contains("hit"))bar.classList.remove("hit");
  const shown=refilling
    ? auctionClock.from+(target-auctionClock.from)*(1-Math.pow(1-since/AUCTION_CLOCK_REFILL_MS,3))
    : target;

  if(fill)fill.style.transform=`scaleX(${Math.max(0,Math.min(1,shown)).toFixed(4)})`;
  if(bar)bar.classList.toggle("danger",total>0&&left/total<=0.4);
  if(timerEl){
    const seconds=Math.ceil(left/1000);
    const txt=`${seconds}`;
    if(timerEl.textContent!==txt)timerEl.textContent=txt;
    timerEl.classList.toggle("danger",seconds<=2);
  }
  return left;
}

function auctionStartTimer(a){
  if(a.clockFrame)cancelWalkFrame(a.clockFrame);
  const tick=()=>{
    a.clockFrame=null;
    if(!a||a.closed||activeAuction!==a)return;
    // The clock is frozen while a single-player game is paused.
    if(a.pausedLeft!=null){a.clockFrame=scheduleWalkFrame(tick);return;}
    if(auctionPaintTimer(a,performance.now())<=0){auctionFinish(a);return;}
    a.clockFrame=scheduleWalkFrame(tick);
  };
  a.clockFrame=scheduleWalkFrame(tick);
}

function auctionPlaceBid(a,p,amount){
  if(!a||a.closed||activeAuction!==a||!p||p.bankrupt||p.left||!tIsFree(a.tile))return false;
  const min=a.currentBid+AUCTION_STEP;
  const bid=Math.floor(Number(amount)||0);
  if(bid<min||bid>p.money)return false;
  /* Outbidding yourself spends money for nothing, so it is refused here rather
     than merely hidden by the buttons. auctionCanBid already keeps the row from
     offering it; this is the same rule enforced where it cannot be bypassed -
     a stale button clicked before the next snapshot, or a bot reaction landing
     after the human has already taken the lead. */
  if(a.highestBidder===p.id)return false;
  if(mp.active&&!mp.host){
    if(!mpIsLocalPlayer(p)||!mp.connected)return false;
    mpSend({kind:"action",playerId:mp.clientId,action:{type:"auctionBid",amount:bid,tileId:a.tile.id}});
    return true;
  }

  // A bot's safety limit is checked again at the exact moment it bids.
  if(!p.human&&bid>p.money-botAuctionReserve(p))return false;

  a.currentBid=bid;
  a.highestBidder=p.id;
  a.history.push({playerId:p.id,amount:bid,time:Date.now()});
  auctionResetTimer(a);
  SFX.coin();
  auctionLogBid(p,bid);
  renderAuction(a);
  auctionScheduleBotReaction(a);
  if(mp.active&&mp.host){
    mpRealtimeEvent("AUCTION_BID",{playerId:p.mpClientId||null,playerIndex:p.id,tileId:a.tile.id,amount:bid});
    mpCommitState("auction-bid",true);
  }
  return true;
}

function auctionMaxBidFor(bot,t){
  return botAuctionMaxBid(bot,t);
}

function auctionPickBot(a){
  const min=a.currentBid+AUCTION_STEP;
  const candidates=a.bots.filter(b=>{
    if(!b||b.bankrupt||b.id===a.highestBidder)return false;
    const max=auctionMaxBidFor(b,a.tile);
    return max>=min&&b.money>=min&&b.money-botAuctionReserve(b)>=min;
  });
  if(!candidates.length)return null;

  // Pick the bot with the strongest strategic reason to fight.
  candidates.sort((x,y)=>{
    const xv=auctionMaxBidFor(x,a.tile);
    const yv=auctionMaxBidFor(y,a.tile);
    if(yv!==xv)return yv-xv;
    return x.id-y.id;
  });
  return candidates[0];
}

function auctionNextBotBid(a,bot){
  if(!a||a.closed||activeAuction!==a||!bot)return false;
  const min=a.currentBid+AUCTION_STEP;
  const max=auctionMaxBidFor(bot,a.tile);
  if(max<min||bot.money-botAuctionReserve(bot)<min)return false;

  // Do not blindly +$10. Jump a sensible part of the remaining gap,
  // with a small cap so bids look deliberate rather than scripted.
  const gap=max-min;
  let jump;
  if(gap<=20)jump=gap;
  else if(gap<=60)jump=20+Math.floor(Math.random()*21); // 20–40
  else jump=30+Math.floor(Math.random()*31);             // 30–60

  let bid=Math.min(max,min+Math.max(AUCTION_STEP,jump));

  // Round to the auction step without exceeding the bot's ceiling.
  bid=Math.floor(bid/AUCTION_STEP)*AUCTION_STEP;
  if(bid<min)bid=min;
  if(bid>max)bid=Math.floor(max/AUCTION_STEP)*AUCTION_STEP;
  if(bid<min)return false;

  return auctionPlaceBid(a,bot,bid);
}

function auctionScheduleBotReaction(a){
  if(!a||a.closed)return;
  a.botTimers.forEach(id=>clearTimeout(id));
  a.botTimers.clear();

  const bot=auctionPickBot(a);
  if(!bot)return;

  const localRun=runId;
  /* Bot reaction delays are fractions of the auction clock, so the number of
     bot turns per auction stays the same whatever its length. */
  const span=auctionClockTotal();
  const minD=isFast()?Math.round(span*.10):Math.round(span*.15);
  const maxD=isFast()?Math.round(span*.25):Math.round(span*.45);
  const delay=minD+Math.floor(Math.random()*(maxD-minD+1));

  const id=setTimeout(()=>{
    a.botTimers.delete(id);
    whenRunning(()=>{
      if(!validRun(localRun)||a.closed||activeAuction!==a||state===STATES.GAME_OVER)return;
      auctionNextBotBid(a,bot);
    });
  },delay);
  a.botTimers.add(id);
}

/* Live auction rendering runs on every host state tick, so only what changed
   is touched: the bid history is keyed and rebuilt only when bids differ, the
   title is written once, and the numbers update in place. Rewriting rows
   would restart their entry animation three times a second. */

/* Bidding controls: three rungs and a field. Each rung shows the total it will
   bid, not the increase, and the rungs are multiples of the current price so
   they stay useful at any level. Anything above the top rung is typed.
   Rungs are rounded up to the minimum step, so every bid is legal, and rungs
   the player cannot afford are dimmed rather than hidden. */

const AUCTION_BID_MULTIPLIERS=[1.5,2.5];
function auctionRoundUp(v){const s=AUCTION_STEP;return Math.ceil(v/s)*s;}
/* The rungs for the current price as absolute amounts, de-duplicated. The
   minimum raise is always first, every rung is floored at it (an empty board
   would otherwise give a $0 rung), and there are never more than three. */
const AUCTION_MAX_RUNGS=3;
function auctionBidRungs(a){
  const min=a.currentBid+AUCTION_STEP;
  const set=new Set([min]);
  /* Scaled off the current price, except before the first bid - where the price
     is zero and every multiple of it is zero too, which would collapse the row
     to a single $10 button at the exact moment the player is looking for an
     opening. With nothing on the table the minimum raise is the base instead, so
     an opening row reads $10 / $20 / $30. */
  const base=a.currentBid>0?a.currentBid:min;
  AUCTION_BID_MULTIPLIERS.forEach(m=>{const v=auctionRoundUp(base*m);set.add(Math.max(min,v));});
  return [...set].sort((x,y)=>x-y).slice(0,AUCTION_MAX_RUNGS);
}
/* Whether this player may raise at all right now.

   Two auction rules live here rather than in the markup, because the markup is
   only one of the callers: a player who already leads has nothing to outbid,
   and a player who cannot cover the minimum raise has no move at all.
   auctionPlaceBid re-checks the money side, so this only decides what is drawn. */
function auctionCanBid(a,me){
  if(!a||a.closed||!me||me.bankrupt||!tIsFree(a.tile))return false;
  if(a.highestBidder===me.id)return false;
  return me.money>=a.currentBid+AUCTION_STEP;
}
/* The live buttons: the rungs this player can actually pay for, in order.
   A rung beyond the purse is not drawn. richup shortens the row for a short
   purse instead of greying out the far end, and that also stops the row
   offering a bid the engine would refuse. */
function auctionBidOptions(a,me){
  if(!auctionCanBid(a,me))return [];
  const cash=Math.max(0,Math.floor(me.money));
  return auctionBidRungs(a).filter(bid=>bid<=cash);
}
function auctionBidLadderHtml(a,me){
  const opts=auctionBidOptions(a,me);
  if(me&&a.highestBidder===me.id&&!me.bankrupt&&!a.closed){
    // Leading: the same row stays in place, greyed out and inert, so the player
    // can see the next rungs but cannot outbid themselves. No data-bid-amount,
    // so the click handler has nothing to pick up even if the disabled state
    // were ever bypassed.
    const cash=Math.max(0,Math.floor(me.money));
    const rungs=auctionBidRungs(a).filter(bid=>bid<=cash);
    if(rungs.length){
      const cols=`grid-template-columns:repeat(${rungs.length},minmax(0,1fr))`;
      const off=rungs.map((bid,i)=>`<button class="btn auction-bid-step auction-bid-step-off${i?" auction-bid-step-lg":""}" type="button" disabled aria-disabled="true" title="You are the highest bidder">$${bid}</button>`).join("");
      return `<div class="auction-bid-ladder" style="${cols}">${off}</div>`;
    }
  }
  if(!opts.length){
    const why=(me&&a.highestBidder===me.id)
      ?("You are already the highest bidder.")
      :("Not enough cash to raise the bid.");
    return `<div class="auction-bid-ladder"></div><div class="auction-bid-none">${why}</div>`;
  }
  // The column count follows the number of live buttons so they always fill
  // the width - two buttons spread over the row read better than two of three.
  const cols=`grid-template-columns:repeat(${opts.length},minmax(0,1fr))`;
  const buttons=opts.map((bid,i)=>`<button class="btn yes auction-bid-step${i?" auction-bid-step-lg":""}" data-bid-amount="${bid}">$${bid}</button>`).join("");
  return `<div class="auction-bid-ladder" style="${cols}">${buttons}</div>`;
}
function auctionBidControlsHtml(a,me){
  return `<div class="auction-bid-controls">${auctionBidLadderHtml(a,me)}</div>`;
}
/* One click, one bid: the lock stops a double click from sending two bids
   before the next snapshot arrives. The key includes the amount, so a click
   on a different rung is never swallowed, and a rejected bid releases it. */
function wireAuctionBidControls(a,me,bg){
  if(!bg)return;
  // Bound on the wrapper, which the sync never replaces, and delegated to the
  // button. The row itself IS rebuilt whenever the price moves, so a listener on
  // the row would be thrown away with the first rebuild.
  const host=bg.querySelector(".auction-bid-controls");
  if(!host)return;
  host.addEventListener("click",e=>{
    const b=e.target.closest("[data-bid-amount]");
    if(!b||b.disabled)return;
    const amount=Number(b.dataset.bidAmount);
    const guardKey=a.currentBid+"|"+amount;
    if(host._lastKey===guardKey)return;
    host._lastKey=guardKey;
    // The button carries the total it places, so the click is that amount and
    // not a step added to the current price.
    if(auctionPlaceBid(a,me,amount)===false)host._lastKey=null;
  });
}
let auctionLastHistoryKey="";
function auctionHistoryKey(a){return (a.history||[]).map(h=>h.playerId+":"+h.amount).join("|");}
// The builder and the sync share one idea of what is on screen. Whichever
// renders the rows records the key here, so the other can compare against
// reality instead of an empty string and rebuild rows that already exist -
// which would restart their entry animation for no reason.
function auctionHistoryRendered(a){auctionLastHistoryKey=auctionHistoryKey(a);return auctionHistoryRows(a);}
function auctionHistoryRows(a){
  return a.history.slice(-6).reverse().map(h=>{
    const who=players[h.playerId];
    return `<div class="auction-history-row" data-bid-row="${h.playerId}:${h.amount}"><span>${escapeHtml(playerLabel(who))}</span><strong>$${h.amount}</strong></div>`;
  }).join("");
}
function syncAuctionModal(a,bg){
  if(!a||!bg)return;
  const leader=a.highestBidder==null?null:players[a.highestBidder];
  const me=(mp.active?mpLocalPlayer():players.find(x=>x.human&&!x.bankrupt))||null;
  const currentEl=bg.querySelector("[data-auction-current]");
  const leaderEl=bg.querySelector("[data-auction-leader]");
  const cashEl=bg.querySelector("[data-auction-cash]");
  const historyEl=bg.querySelector(".auction-history");
  const stepBtn=bg.querySelector(".auction-bid-controls");
  // Text nodes are cheap to compare and cheap to skip: a write that changes
  // nothing still costs a style recalculation.
  const setText=(el,v)=>{if(el&&el.textContent!==v)el.textContent=v;};
  setText(currentEl,`$${a.currentBid}`);
  setText(leaderEl,leader?playerLabel(leader):("No bids"));
  setText(cashEl,`$${Math.max(0,Math.floor(me?.money||0))}`);
  if(historyEl){
    const key=auctionHistoryKey(a);
    if(key!==auctionLastHistoryKey){
      auctionLastHistoryKey=key;
      historyEl.innerHTML=auctionHistoryRows(a)||`<div class="auction-empty">${"No bids yet. Be the first to bid."}</div>`;
    }
  }
  /* The row is a function of the price, the purse and who leads, so it is rebuilt
   whenever any of those change. Rebuilding on a string key rather than on every
   tick matters: a 350ms sync that did not change anything must not replace the
   nodes the player is aiming at, which would drop the hover and the click. */
  if(stepBtn){
    const opts=auctionBidOptions(a,me);
    const leading=!!me&&a.highestBidder===me.id;
    const key=(leading?auctionBidRungs(a).join(","):opts.join(","))+"|"+(leading?"lead":"bid")+"|"+Math.floor(me?.money||0);
    if(key!==stepBtn._bidKey){
      stepBtn._bidKey=key;
      // A fresh row must not inherit the double-click lock of the old one.
      stepBtn._lastKey=null;
      // Buttons and the note are rewritten together so they always match.
      stepBtn.innerHTML=auctionBidLadderHtml(a,me);
    }
  }
  const rule=bg.querySelector(".auction-rule");
  setText(rule,`Minimum raise: $${AUCTION_STEP}. Every new bid resets the ${auctionSeconds()}-second timer.`);
}
/* The auction dialog, built in one place: the property identifies itself on
   top, and the bidding happens underneath it. Keeping this as one template
   means the header and the body cannot drift apart between the single-player
   and multiplayer renders. */
function auctionShellHtml(a,bidsHtml,actionsHtml){
  
  const color=(a.tile&&a.tile.group&&GROUP_COLORS[a.tile.group])||"#8d9aad";
  return `<div class="modal-bg auction-live-bg" style="--auction-color:${escapeHtml(color)}">
    <div class="modal auction-live-modal">
      <header class="auction-prop-head">
        <div class="auction-prop-swatch" aria-hidden="true"></div>
        <div class="auction-prop-text">
          <div class="auction-prop-group">${escapeHtml(propertyGroupLabel(a.tile))}</div>
          <h3 class="auction-prop-title" data-auction-title>${escapeHtml(tileLabel(a.tile))}</h3>
          <div class="auction-prop-meta">
            <span class="auction-prop-price">${"Price"} <b>$${a.tile.price}</b></span>
            ${a.tile.type==="prop"?`<span class="auction-prop-rent">${"Rent"} <b>$${a.tile.rent}</b></span>`:""}
          </div>
        </div>
      </header>
      <div class="auction-body">
        <div class="auction-kicker">${"LIVE AUCTION"}</div>
        ${bidsHtml}
        ${actionsHtml}
      </div>
    </div></div>`;
}

function renderAuction(a){
  if(!a||a.closed)return;
  if(mp.active&&!mp.host)mpEnsureAuctionClock();

  // IMPORTANT: once the live auction is open, never destroy/recreate its modal.
  // Updating the existing DOM keeps the auction visually live with zero flicker.
  if(modalOpen&&modalKind==="auction"){
    const existing=modalRoot.querySelector(".auction-live-bg");
    if(existing){
      syncAuctionModal(a,existing);
      return existing;
    }
  }

  const leader=a.highestBidder==null?null:players[a.highestBidder];
  const me=(mp.active?mpLocalPlayer():players.find(x=>x.human&&!x.bankrupt))||null;
  // Any auction the preview hook leaves behind belongs to a different dialog;
  // renderAuction records its own key below, so clear the old one first.
  auctionLastHistoryKey="";

  const bidsHtml=`
        <div class="auction-body-top">
          <div class="auction-timer-wrap">
            <span>${"Time"}</span>
            <strong id="auctionTimer">${Math.ceil(Math.max(0,a.endsAt-performance.now())/1000)}</strong>
          </div>
          <div class="auction-stats">
            <div><span>${"Current bid"}</span><strong data-auction-current>$${a.currentBid}</strong></div>
            <div><span>${"Highest bidder"}</span><strong data-auction-leader>${escapeHtml(leader?(playerLabel(leader)):("No bids"))}</strong></div>
            <div><span>${T("yourCash")}</span><strong data-auction-cash>$${Math.max(0,Math.floor(me?.money||0))}</strong></div>
          </div>
        </div>
        <div class="auction-clock" id="auctionClock"><div class="auction-clock-fill" id="auctionClockFill"></div></div>
        <div class="auction-history">${auctionHistoryRendered(a)||`<div class="auction-empty">${"No bids yet. Be the first to bid."}</div>`}</div>
        ${auctionBidControlsHtml(a,me)}
        <div class="auction-rule">${`Minimum raise: $${AUCTION_STEP}. Every new bid resets the ${auctionSeconds()}-second timer.`}</div>`;

  const bg=openModal(auctionShellHtml(a,bidsHtml,""),"auction");
  if(!bg)return;
  // Fresh dialog, so a fresh clock. This is the only point the bar is filled
  // outright: every other refill is the eased one in auctionPaintTimer.
  auctionClockHardReset(a);
  wireAuctionBidControls(a,me,bg);
  return bg;
}

function createLiveAuction(turnPlayer,t){
  const bidders=alive().filter(x=>!x.human);
  const a={
    tile:t,
    turnPlayer,
    currentBid:0,
    highestBidder:null,
    closed:false,
    clockSeq:0,
    endsAt:performance.now()+auctionSeconds()*1000,
    lastBidAt:performance.now(),
    history:[],
    bots:bidders,
    botTimers:new Set(),
    rafIds:new Set()
  };
  activeAuction=a;
  log(`Auction started for "${tileLabel(t)}". Bid step: $${AUCTION_STEP}.`);
  toast(`Auction started: ${tileLabel(t)}`);
  renderAuction(a);
  auctionStartTimer(a);
  auctionScheduleBotReaction(a);
  if(mp.active&&mp.host){
    mpRealtimeEvent("AUCTION_STARTED",{tileId:t.id,playerId:turnPlayer?.mpClientId||null,playerIndex:turnPlayer?.id??null});
    mpCommitState("auction-start",true);
  }
  return a;
}

function startHumanAuction(p,t){
  if(!validTurn(p)||state!==STATES.TILE_ACTION||t.owner!=null){completeTileAction(p);return;}
  if(activeAuction){auctionFinish(activeAuction);return;}
  createLiveAuction(p,t);
}

function finishBotAuction(t,actingBot=null){
  if(!t||t.owner!=null||state!==STATES.TILE_ACTION)return;
  const current=actingBot&&validTurn(actingBot)?actingBot:currentPlayer();
  if(activeAuction){auctionFinish(activeAuction);return;}
  createLiveAuction(current,t);
}

function valueForAuction(bot,t){return botAuctionValue(bot,t);}
