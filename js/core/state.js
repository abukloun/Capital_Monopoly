"use strict";

/* Capital — deterministic state-machine engine.
   No async/await, Promise, setTimeout or setInterval are used by the game loop. */

const STATES = Object.freeze({
  WAITING_FOR_ROLL: "WAITING_FOR_ROLL",
  ROLLING: "ROLLING",
  MOVING: "MOVING",
  TILE_ACTION: "TILE_ACTION",
  TURN_END: "TURN_END",
  GAME_OVER: "GAME_OVER"
});

const DICE_FACES = {
  1:[4],2:[0,8],3:[0,4,8],4:[0,2,6,8],5:[0,2,4,6,8],6:[0,2,3,5,6,8]
};
const GROUP_COLORS = {
  brown:"#7a4a2e",lblue:"#7fb8d6",pink:"#c1568e",orange:"#d97a2b",
  red:"#b8382f",yellow:"#d9b53c",green:"#2f7a52",blue:"#2f4f8f"
};
const GROUP_UI = {
  brown:"#8b5a3c",lblue:"#58a9e8",pink:"#d45b91",orange:"#e98a31",
  red:"#e85c62",yellow:"#e4bd48",green:"#329463",blue:"#536fc8"
};
const HOUSE_COST = {brown:50,lblue:50,pink:100,orange:100,red:150,yellow:150,green:200,blue:200};
/* Classic Monopoly rents, per property, as [base, 1 house, 2, 3, 4, hotel].
   This replaces a formula that derived rent from the price, and it is the one
   remaining thing that separated this board from richup.io and from the
   physical game. Everything else here was already classic and still is: the
   price ladder (60,60,100,100,120...400), house costs (50/50/100/100/150/150/
   200/200), railroad rent (25/50/100/200), utility rent (4x and 10x the dice),
   mortgage at half the price, unmortgage at 55%, and the tile layout itself
   with railroads on 5/15/25/35 and utilities on 12/28.

   The old formula charged roughly six times the classic base rent - $12 on a
   $60 property where the real game charges $2 - which made every landing far
   more expensive and games much more volatile than the ones friends already
   play. The multipliers were also shared across every property, while the real
   ladder is hand-tuned per street, so the jump from a bare lot to a hotel was
   the wrong shape as well as the wrong size.

   Keyed by tile id. Each price on this board is unique to one property except
   where the real game also shares it, so this maps straight across. */
const CLASSIC_RENT={
  1:[2,10,30,90,160,250],    3:[4,20,60,180,320,450],
  6:[6,30,90,270,400,550],    8:[6,30,90,270,400,550],    9:[8,40,100,300,450,600],
  11:[10,50,150,450,625,750], 13:[10,50,150,450,625,750], 14:[12,60,180,500,700,900],
  16:[14,70,200,550,750,950], 18:[14,70,200,550,750,950], 19:[16,80,220,600,800,1000],
  21:[18,90,250,700,875,1050],23:[18,90,250,700,875,1050],24:[20,100,300,750,925,1100],
  26:[22,110,330,800,975,1150],27:[22,110,330,800,975,1150],29:[24,120,360,850,1025,1200],
  31:[26,130,390,900,1100,1275],32:[26,130,390,900,1100,1275],34:[28,150,450,1000,1200,1400],
  37:[35,175,500,1100,1300,1500],39:[50,200,600,1400,1700,2000]
};
function rentLadder(t){
  const row=t?CLASSIC_RENT[t.id]:null;
  return row||[0,0,0,0,0,0];
}
const PLAYER_COLORS = ['#e7b34c','#4ca6e7','#e05c5c','#4caf7d','#b877e0','#3ad1c4','#e0904c','#c7d63f'];
const BOT_NAMES_EN = ['Bot Anna','Bot Mark','Bot Irina','Bot Oleg','Bot Elena','Bot Timur','Bot Sofia','Bot Victor'];
const BOT_NAMES = BOT_NAMES_EN;

const tileEN = [
  "GO","Rio","COMMUNITY CHEST","São Paulo","Income Tax","Heathrow Airport","Khiva","CHANCE","Bukhara","Tashkent",
  "JAIL / JUST VISITING","Istanbul","Electric Company","Ankara","Izmir","Osaka Airport","Dubai","COMMUNITY CHEST","Abu Dhabi","Sharjah",
  "VACATION","Tokyo","CHANCE","Yokohama","Nagoya","Changi Airport","Madrid","Barcelona","Water Works","Valencia",
  "GO TO JAIL","Amsterdam","Rotterdam","COMMUNITY CHEST","The Hague","Frankfurt Airport","CHANCE","San Francisco","Luxury Tax","New York"
];
const translations = {
  en:{
    menuSub:"BUY · BUILD · TRADE · WIN",play:"Play with bots",multiplayer:"Create game (multiplayer)",join:"Join by code",how:"How to play",
    setup:"Game setup",nickname:"Your nickname",players:"Total players (you + bots)",startingMoney:"Starting capital",start:"Start game",back:"Back",turn:"Turn",yourTurn:" (your turn)",roll:"Roll Dice",
    welcome:"Welcome! Roll the dice to start.",gameStarted:"Game started! Roll the dice.",playersTitle:"Players",logTitle:"Game Log",chance:"CHANCE",chest:"COMMUNITY CHEST",chestShort:"CHEST",
    go:"GO",jail:"JAIL / JUST VISITING",freeParking:"VACATION",goJail:"GO TO JAIL",owner:"Owner",free:"Unowned",price:"Price",rent:"Rent",mortgage:"Mortgaged",
    buildHouse:"Build house",buildHotel:"Build hotel",sellHouse:"Sell building",mortgageBtn:"Mortgage",unmortgage:"Unmortgage",close:"Close",buy:"Buy",startAuction:"Auction",
    freeProperty:"Available property.",buyQuestion:"Buy for",yourCash:"Your cash",bidTitle:"Auction",bankrupt:"Bankrupt",winner:"wins",playAgain:"Play again",mainMenu:"Main menu",trade:"Trade",save:"Save",
    gameOver:"Game over",actions:"Actions",tradeBtn:"Trade",saveBtn:"Save",tutorial:"Tutorial",soundOn:"🔊 Sound",soundOff:"🔇 Sound",musicSettings:"🎵 Background music",musicVolume:"Volume",musicHint:"Music volume is adjusted separately from sound effects.",dieLabel:"Die",diceLabel:"Dice",noBotProps:"No bot properties are available for trade.",decline:"Decline",ok:"OK",devTitle:"DEVELOPER PANEL",devSub:"TESTING ONLY",devPlayer:"Player / bot",devAmount:"Amount",devAdd:"＋ Add money",devSubMoney:"－ Subtract money",dev10k:"＋ $10,000",devZero:"Set $0",devWin:"🏆 Win game",devLose:"💀 Lose game",devProps:"🏠 All properties to me",devDiceLabel:"Next turn dice",devApply:"Apply",devClose:"Close developer panel",speed:"Game speed",speedNormal:"Normal",speedFast:"Fast"
  }
};

let lang = "en";
let players = [];
let turn = 0;
let state = STATES.WAITING_FOR_ROLL;
let runId = 0;
let extraTurnPending = false;
let lastRollTotal = 0;
let lastDice = [1,1];
let previousMoney = new Map();
// Keep player rows and inventory handlers stable between state updates.
const playerPanelCache = new Map();
const rentIndicators = new Map();
let boardVisualDirty=true;
let tooltip = null;
let modalOpen = false;
let modalKind = null;
let animationFrames = new Set();
const botTimers=new Set();
let selectedCount = 4;
let selectedStartingMoney = 1500;
window.chosenStartingMoney = selectedStartingMoney;
/* ---------- Game rules (RichUp-style room settings) ----------
   One object drives every optional rule. The defaults are exactly the rules
   the game shipped with, so a room that never opens this panel plays
   identically to before. The host owns the object: guests receive it with the
   start message, with every snapshot (so a reconnect picks it up) and live in
   the lobby via "lobbySettings". Settings values are never trusted from a
   guest, and every field is clamped by sanitizeGameSettings. */
const GAME_SETTINGS_DEFAULTS={startingCash:1500,goBonus:200,jailFine:50,incomeTaxMode:"flat",incomeTaxPercent:10,turnTimer:0,auctionOnDecline:true,doubleRentOnMonopoly:true,evenBuild:true,freeParkingPot:false,botDifficulty:"normal",randomizePlayerOrder:false,rentWhileInJail:true,mortgageEnabled:true,lateGameRentBoost:false};
const GAME_SETTINGS_KEY="capital.gameSettings.v1";
let gameSettings={...GAME_SETTINGS_DEFAULTS};
let freeParkingPotAmount=0;
let inventoryHoverPlayerId=null;
try{const raw=localStorage.getItem(GAME_SETTINGS_KEY);if(raw)gameSettings=sanitizeGameSettings(JSON.parse(raw));}catch(_){}
function sanitizeGameSettings(v){
  const out={...GAME_SETTINGS_DEFAULTS};
  if(!v||typeof v!=="object")return out;
  const num=(x,min,max,d)=>{x=Math.round(Number(x));return Number.isFinite(x)?Math.min(max,Math.max(min,x)):d;};
  const cash=num(v.startingCash,500,3000,1500);
  out.startingCash=[500,1000,1500,2000,3000].includes(cash)?cash:1500;
  out.goBonus=num(v.goBonus,0,2000,200);
  out.jailFine=num(v.jailFine,0,1000,50);
  out.incomeTaxMode=v.incomeTaxMode==="percent"?"percent":"flat";
  out.incomeTaxPercent=num(v.incomeTaxPercent,1,50,10);
  out.turnTimer=v.turnTimer>0?Math.min(300,Math.max(30,Math.round(Number(v.turnTimer)/30)*30||30)):0;
  out.auctionOnDecline=v.auctionOnDecline!==false;
  out.doubleRentOnMonopoly=v.doubleRentOnMonopoly!==false;
  out.evenBuild=v.evenBuild!==false;
  out.freeParkingPot=!!v.freeParkingPot;
  out.botDifficulty=["easy","normal","hard"].includes(v.botDifficulty)?v.botDifficulty:"normal";
  out.randomizePlayerOrder=!!v.randomizePlayerOrder;
  out.rentWhileInJail=v.rentWhileInJail!==false;
  out.mortgageEnabled=v.mortgageEnabled!==false;
  out.lateGameRentBoost=!!v.lateGameRentBoost;
  return out;
}
function persistGameSettings(){try{localStorage.setItem(GAME_SETTINGS_KEY,JSON.stringify(gameSettings));}catch(_){}}
function applyGameSettings(s){
  const next=sanitizeGameSettings(s);
  if(JSON.stringify(next)===JSON.stringify(gameSettings))return;
  gameSettings=next;
  selectedStartingMoney=gameSettings.startingCash;
  window.chosenStartingMoney=selectedStartingMoney;
  renderVacationPot();
  try{const el=document.getElementById("startingMoneySelect");if(el)el.value=String(selectedStartingMoney);}catch(_){}
  persistGameSettings();
  if(typeof renderSetupExtras==="function")renderSetupExtras();
}
function goPassBonus(){return Math.max(0,Math.round(Number(gameSettings.goBonus)||0));}
// Landing exactly on GO pays one and a half times the pass bonus ($300 on the default $200).
function goLandingBonus(){return Math.round(goPassBonus()*1.5);}
function jailFineAmount(){return Math.max(0,Math.round(Number(gameSettings.jailFine)||0));}
function turnTimerLimit(){const v=Number(gameSettings.turnTimer);return v>0?v*1000:0;}
function botDifficultyTune(){const d=gameSettings.botDifficulty;return d==="easy"?{valueMult:.75,reserveExtra:250}:d==="hard"?{valueMult:1.15,reserveExtra:0}:{valueMult:1,reserveExtra:0};}
function gameSettingsSummary(s){
  const d=GAME_SETTINGS_DEFAULTS,out=[];
  if(s.startingCash!==d.startingCash)out.push(`Start $${s.startingCash}`);
  if(s.goBonus!==d.goBonus)out.push(`GO +$${s.goBonus}`);
  if(s.turnTimer)out.push(`Turn ${s.turnTimer}s`);
  if(s.jailFine!==d.jailFine)out.push(`Jail $${s.jailFine}`);
  if(s.incomeTaxMode!=="flat")out.push(`Tax ${s.incomeTaxPercent}%`);
  if(!s.auctionOnDecline)out.push("No auctions");
  if(!s.doubleRentOnMonopoly)out.push("No x2 rent");
  if(!s.rentWhileInJail)out.push("No rent in jail");
  if(!s.mortgageEnabled)out.push("No mortgage");
  if(!s.evenBuild)out.push("Free build");
  if(s.lateGameRentBoost)out.push("Late rent +25%");
  if(s.freeParkingPot)out.push("Vacation Cash");
  if(s.randomizePlayerOrder)out.push("Random order");
  if(s.botDifficulty!=="normal")out.push(`Bots ${s.botDifficulty}`);
  return out.length?out.join(" · "):"Classic rules";
}
let completedRounds = 0;
let totalTurns = 0;
let fastPace = false;
let movingPlayerId = null;
let movingPieceEl = null;
let localWalkFrame = null;
// Tile count of the move currently being animated, so the 2D walker builds
// one waypoint per tile. Set by animateMove, read by animatePieceTo.
let moveStepCount = 1;
let mpAuthoritativeMovement = null;
let pendingRoll = null;
let mpRemoteMovement = null;
let mpPendingTrade = null;
let boardView = "2d";
let toastStack = null;
let soundEnabled = true;
let audioCtx = null;
let devDiceOverride = null;
let gameLog = [];
/* Authoritative turn-dialog STATE, never markup.
   The host used to ship its own modalRoot.innerHTML to every guest, which
   meant any unescaped value that reached that DOM (a nickname, a card text,
   a tile name) executed as HTML in all other players' browsers. The host now
   sends only the small set of facts needed to rebuild the dialog, and each
   client renders it with the same builder the host would have used, escaping
   locally in its own language. */
let authoritativeModalData = null;
