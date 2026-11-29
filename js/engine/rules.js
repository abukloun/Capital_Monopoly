"use strict";

function hasMonopoly(pid,group){if(pid==null)return false;const groupTiles=TILES.filter(t=>t.type==="prop"&&t.group===group);return groupTiles.length>0&&groupTiles.every(t=>t.owner===pid);}
function calcRent(t){
  if(!t||t.mortgaged)return 0;
  // The owner sitting in Jail suspends rent only when the room turns that
  // rule on; the mortgage switch is honoured at every mortgage entry point.
  if(t.owner!=null&&!gameSettings.rentWhileInJail){const o=players[t.owner];if(o&&o.inJail)return 0;}
  // Unowned: show the base rent a first owner would charge.
  if(t.owner==null)return t.type==="prop"?t.rent:t.type==="station"?25:t.type==="util"?lastRollTotal*4:0;
  let rent=0;
  if(t.type==="station"){const n=TILES.filter(x=>x.type==="station"&&x.owner===t.owner&&!x.mortgaged).length;rent=n?25*Math.pow(2,n-1):0;}
  else if(t.type==="util"){const n=TILES.filter(x=>x.type==="util"&&x.owner===t.owner&&!x.mortgaged).length;rent=lastRollTotal*(n>=2?10:4);}
  else {const ladder=rentLadder(t);const level=t.hotel?5:(t.houses||0);rent=level>0?ladder[level]:(hasMonopoly(t.owner,t.group)&&gameSettings.doubleRentOnMonopoly?ladder[0]*2:ladder[0]);}
  return fastPace&&gameSettings.lateGameRentBoost?Math.round(rent*1.25):rent;
}
function groupHasMortgage(t){return t?.type==="prop"&&TILES.some(x=>x.type==="prop"&&x.group===t.group&&x.mortgaged);}
function groupHasBuildings(t){return t?.type==="prop"&&TILES.some(x=>x.type==="prop"&&x.group===t.group&&(x.hotel||(x.houses||0)>0));}
// Buildings stay with the color group, so a property is only tradable while its group is unbuilt.
function isTradable(t){return !!t&&["prop","station","util"].includes(t.type)&&!groupHasBuildings(t);}
function canMortgage(t){return !!gameSettings.mortgageEnabled&&!!t&&["prop","station","util"].includes(t.type)&&t.owner!=null&&!t.mortgaged&&!groupHasBuildings(t);}
function canBuildHouse(t){if(!t||t.type!=="prop"||t.owner==null||t.hotel||t.mortgaged||!hasMonopoly(t.owner,t.group)||groupHasMortgage(t)||t.houses>=4)return false;return gameSettings.evenBuild?TILES.filter(x=>x.type==="prop"&&x.group===t.group).every(x=>x.hotel||x.houses>=t.houses):true;}
function canBuildHotel(t){if(!t||t.type!=="prop"||t.owner==null||t.hotel||t.mortgaged||t.houses<4||!hasMonopoly(t.owner,t.group)||groupHasMortgage(t))return false;return TILES.filter(x=>x.type==="prop"&&x.group===t.group).every(x=>x.hotel||x.houses>=4);}

function sendToJail(p){if(!p)return;p.pos=10;p.inJail=true;p.jailAttempts=0;p.doubles=0;extraTurnPending=false;playJailSfx();log(`${playerLabel(p)} goes to Jail!`);showActionEvent("jail",p,{titleEn:"SENT TO JAIL",detailEn:"Go to Jail",icon:"🔒",tone:"red",duration:1500});renderTokens();renderPlayers();}
function botRaiseCash(p,target=0,maxSteps=8){
  if(!p||p.money>=target)return 0;
  // By default a bot may liquidate at most 8 assets/levels in one pass.
  // Debt settlement passes Infinity so nobody goes bankrupt while holding assets.
  let guard=0;
  for(const t of TILES.filter(t=>t.owner===p.id&&t.type==="prop"&&(t.houses>0||t.hotel))){
    if(p.money>=target||guard>=maxSteps)break;
    if(t.hotel&&guard<maxSteps){t.hotel=false;t.houses=4;p.money+=HOUSE_COST[t.group]/2;guard++;}
    while(t.houses>0&&p.money<target&&guard<maxSteps){
      t.houses--;p.money+=HOUSE_COST[t.group]/2;guard++;
    }
  }
  if(p.money>=target||guard>=maxSteps)return guard;
  for(const t of TILES.filter(t=>t.owner===p.id&&!t.mortgaged&&["prop","station","util"].includes(t.type)&&!groupHasBuildings(t)).sort((a,b)=>(a.price||0)-(b.price||0))){
    if(p.money>=target||guard>=maxSteps)break;
    t.mortgaged=true;p.money+=Math.round((t.price||200)/2);guard++;
  }
  return guard;
}
/* Declare bankruptcy for real: out of the game, assets to the creditor or the
   bank, creditor made whole for the part that was never paid. Split out of
   checkBankrupt so the debt dialog can reach the same end state deliberately
   rather than as a side effect of running out of money. */
function declareBankruptcy(p,creditorId=null){
  if(!p||p.bankrupt)return true;
  p.bankrupt=true;
  returnJailCards(p);
  const creditor=creditorId!=null?players[creditorId]:null;
  /* The creditor takes whatever cash the debtor actually has, and nothing else.

     This used to read `creditor.money = Math.max(0, creditor.money + p.money)`,
     on a comment claiming the creditor had already been paid in full and this
     was clawing back the unpaid part. That is wrong twice over.

     p.money is only non-negative on the paths that reach here through
     requirePayment, so on those it happened to be harmless. But checkBankrupt is
     also called after a card's "collect from each player" (checkBankrupt(o,p.id)),
     where p.money has already gone NEGATIVE. There the old line debited the
     creditor by the size of the shortfall: a player landing a Collect From
     Everyone card against someone who could not cover it took money away from
     them. The creditor is never pre-paid before a bankruptcy on any path, so
     there is no clawback to do - just hand over the cash that exists. */
  if(creditor&&!creditor.bankrupt)creditor.money=Math.max(0,creditor.money+Math.max(0,p.money));
  p.money=0;
  /* Every property the bankrupt player held returns to the bank immediately:
     owner cleared, buildings and mortgage state wiped, so the next player who
     lands on the tile sees the ordinary buy offer. The bankrupt flag alone
     already locks the former owner out of acting, but leaving the tiles
     registered to them would leave rent flowing to a player who can never
     collect a turn again. */
  TILES.forEach(t=>{if(t.owner===p.id){t.owner=null;t.houses=0;t.hotel=false;t.mortgaged=false;}});
  log(`${playerLabel(p)} cannot pay and goes bankrupt.`);playBankruptSfx();showActionEvent("bankrupt",p,{titleEn:"BANKRUPT",detailEn:"The player can no longer pay",amount:null,icon:"💀",tone:"red",duration:1600});renderTokens();renderPlayers();return true;
}
function checkBankrupt(p,creditorId=null){
  if(!p||p.bankrupt)return !!p?.bankrupt;
  if(p.money>=0)return false;
  // Bots and anyone not at the keyboard liquidate automatically: there is
  // nobody to press the buttons. A human at the keyboard gets the debt dialog
  // instead - see requirePayment - so nothing of theirs moves without a click.
  const sold=botRaiseCash(p,0,Infinity);
  if(sold>0){
    log(`${playerLabel(p)} sells buildings and mortgages property to cover a debt.`);
    renderTokens();renderPlayers();
  }
  if(p.money>=0)return false;
  return declareBankruptcy(p,creditorId);
}
window.checkBankrupt=checkBankrupt;
