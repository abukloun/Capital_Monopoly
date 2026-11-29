"use strict";

const boardEl = document.getElementById("board");
const centerEl = document.getElementById("center");
const gameWrap = document.getElementById("gameWrap");
const menuScreen = document.getElementById("menuScreen");
const setupScreen = document.getElementById("setupScreen");
const modalRoot = document.getElementById("modalRoot");
const howModalRoot = document.getElementById("howModalRoot");
const rollBtn = document.getElementById("rollBtn");
const endTurnBtn = document.getElementById("endTurnBtn");

const P=(id,name,group,price)=>({id,type:"prop",name,group,price,rent:(CLASSIC_RENT[id]||[0,0,0,0,0,0])[0],owner:null,houses:0,hotel:false,mortgaged:false});
const S=(id,name)=>({id,type:"station",name,price:200,owner:null,mortgaged:false});
const U=(id,name)=>({id,type:"util",name,price:150,owner:null,mortgaged:false});

const TILES = [
  {id:0,type:"go",name:"GO"}, P(1,"Rio","brown",60), {id:2,type:"chest",name:"COMMUNITY CHEST"}, P(3,"São Paulo","brown",60),
  {id:4,type:"tax",name:"Income Tax",amount:200}, S(5,"Heathrow Airport"), P(6,"Khiva","lblue",100), {id:7,type:"chance",name:"CHANCE"}, P(8,"Bukhara","lblue",100), P(9,"Tashkent","lblue",120),
  {id:10,type:"jail",name:"JAIL / JUST VISITING"}, P(11,"Istanbul","pink",140), U(12,"Electric Company"), P(13,"Ankara","pink",140), P(14,"Izmir","pink",160),
  S(15,"Osaka Airport"), P(16,"Dubai","orange",180), {id:17,type:"chest",name:"COMMUNITY CHEST"}, P(18,"Abu Dhabi","orange",180), P(19,"Sharjah","orange",200),
  {id:20,type:"vacation",name:"VACATION"}, P(21,"Tokyo","red",220), {id:22,type:"chance",name:"CHANCE"}, P(23,"Yokohama","red",220), P(24,"Nagoya","red",240),
  S(25,"Changi Airport"), P(26,"Madrid","yellow",260), P(27,"Barcelona","yellow",260), U(28,"Water Works"), P(29,"Valencia","yellow",280),
  {id:30,type:"gotojail",name:"GO TO JAIL"}, P(31,"Amsterdam","green",300), P(32,"Rotterdam","green",300), {id:33,type:"chest",name:"COMMUNITY CHEST"}, P(34,"The Hague","green",320),
  S(35,"Frankfurt Airport"), {id:36,type:"chance",name:"CHANCE"}, P(37,"San Francisco","blue",350), {id:38,type:"tax",name:"Luxury Tax",amount:100}, P(39,"New York","blue",400)
];

const CHANCE_CARDS=[
  {t:"Advance to GO. Collect {goLand}.",en:"Advance to GO. Collect {goLand}.",moveTo:0},
  {t:"Advance to New York.",en:"Advance to New York.",moveTo:39},
  {t:"Advance to Nagoya. If you pass GO, collect {goPass}.",en:"Advance to Nagoya. If you pass GO, collect {goPass}.",moveTo:24},
  {t:"Advance to Istanbul. If you pass GO, collect {goPass}.",en:"Advance to Istanbul. If you pass GO, collect {goPass}.",moveTo:11},
  {t:"Advance to the nearest airport.",en:"Advance to the nearest airport.",moveNearest:"station"},
  {t:"Go back 3 spaces.",en:"Go back 3 spaces.",moveBy:-3},
  {t:"Go directly to Jail.",en:"Go directly to Jail.",jail:true},
  {t:"Get Out of Jail Free.",en:"Get Out of Jail Free.",card:"jail_free"},
  {t:"The bank pays you a dividend of $50.",en:"The bank pays you a dividend of $50.",m:50},
  {t:"The city council awarded you a bonus.",en:"The city council awarded you a bonus.",m:200},
  {t:"Speeding fine.",en:"Speeding fine.",m:-50},
  {t:"You won the lottery.",en:"You won the lottery.",m:150},
  {t:"General repairs: pay $25 per house and $100 per hotel.",en:"General repairs: pay $25 per house and $100 per hotel.",repairs:[25,100]},
  {t:"You have been elected chairman — pay each player $50.",en:"You have been elected chairman — pay each player $50.",payEach:50},
  {t:"Tax refund.",en:"Tax refund.",m:100},
  {t:"Street repairs near your property.",en:"Street repairs near your property.",m:-100}
];
const CHEST_CARDS=[
  {t:"Advance to GO. Collect {goLand}.",en:"Advance to GO. Collect {goLand}.",moveTo:0},
  {t:"Bank error in your favor.",en:"Bank error in your favor.",m:200},
  {t:"Pay medical bills.",en:"Pay medical bills.",m:-80},
  {t:"You sold your shares.",en:"You sold your shares.",m:120},
  {t:"Get Out of Jail Free.",en:"Get Out of Jail Free.",card:"jail_free"},
  {t:"Go directly to Jail.",en:"Go directly to Jail.",jail:true},
  {t:"You inherited money from a distant relative.",en:"You inherited money from a distant relative.",m:150},
  {t:"Charity contribution.",en:"Charity contribution.",m:-50},
  {t:"Insurance refund.",en:"Insurance refund.",m:100},
  {t:"It's your birthday — collect $10 from every player.",en:"It's your birthday — collect $10 from every player.",collectEach:10},
  {t:"Street repairs: pay $40 per house and $115 per hotel.",en:"Street repairs: pay $40 per house and $115 per hotel.",repairs:[40,115]},
  {t:"Pay hospital fees of $100.",en:"Pay hospital fees of $100.",m:-100},
  {t:"Receive a $25 consultancy fee.",en:"Receive a $25 consultancy fee.",m:25},
  {t:"You won second prize in a beauty contest.",en:"You won second prize in a beauty contest.",m:10}
];

function T(k){return (translations[lang]&&translations[lang][k])||translations.en[k]||k;}
const BOARD_SHORT_EN={
1:"Rio",3:"São Paulo",4:"Income Tax",5:"Heathrow Airport",6:"Khiva",8:"Bukhara",9:"Tashkent",10:"Jail",11:"Istanbul",12:"Electric",13:"Ankara",14:"Izmir",15:"Osaka Airport",16:"Dubai",17:"Chest",18:"Abu Dhabi",19:"Sharjah",20:"Vacation",21:"Tokyo",23:"Yokohama",24:"Nagoya",25:"Changi Airport",26:"Madrid",27:"Barcelona",28:"Water Works",29:"Valencia",30:"Go To Jail",31:"Amsterdam",32:"Rotterdam",33:"Chest",34:"The Hague",35:"Frankfurt Airport",37:"San Francisco",38:"Luxury Tax",39:"New York"
};
const CITY_FLAGS={1:"🇧🇷",3:"🇧🇷",6:"🇺🇿",8:"🇺🇿",9:"🇺🇿",11:"🇹🇷",13:"🇹🇷",14:"🇹🇷",16:"🇦🇪",18:"🇦🇪",19:"🇦🇪",21:"🇯🇵",23:"🇯🇵",24:"🇯🇵",26:"🇪🇸",27:"🇪🇸",29:"🇪🇸",31:"🇳🇱",32:"🇳🇱",34:"🇳🇱",37:"🇺🇸",39:"🇺🇸"};
function cityFlag(id){return CITY_FLAGS[Number(id)]||"";}
const BOARD_ICON_PATHS={
  airport:'<path d="M3 12.2 21 5.5c.9-.3 1.6.7 1.1 1.5l-5.5 8.1-1 5.5-2.1 1-1.6-5.1-4.3 2.1-.2 2.9-1.5.7-1.2-3.6-2.9-1.5.6-1.5 3 .2 2.1-4.3-5.1-1.5 1-2.1 5.6-1Z"/>',
  power:'<path d="M13.2 2 5.5 13h5.8L10.8 22 18.5 11h-5.8L13.2 2Z"/>',
  water:'<path d="M12 2.5s6.2 7.1 6.2 11.7a6.2 6.2 0 0 1-12.4 0C5.8 9.6 12 2.5 12 2.5Z"/><path d="M8.8 15.2a3.3 3.3 0 0 0 3.2 2.5"/>',
  tax:'<path d="M6 3.5h12v17l-2.1-1.4-1.9 1.4-2-1.4-2 1.4-2-1.4L6 20.5v-17Z"/><path d="M9 8h6M9 12h2M13.5 15.5h.1"/>',
  chance:'<path d="m12 2 2.8 6.2 6.8.7-5 4.6 1.4 6.6-6-3.4-6 3.4 1.4-6.6-5-4.6 6.8-.7L12 2Z"/>',
  chest:'<path d="M3 8h18v12H3zM3 8l2-4h14l2 4M3 13h18M10 12v2h4v-2"/>',
  jail:'<path d="M5 21V5h14v16M9 5v16m6-16v16M3 21h18"/>',
  palm:'<path d="M12 11v10m-3 0h6M12 11c-2-4-5-5-8-4 1 3 4 5 8 5m0-1c0-4 2-6 5-7 0 3-1 6-5 8m0-1c2-3 5-3 8-2-1 3-4 4-8 4"/><path d="M5 21c2-1 4-1 7 0 3-1 5-1 7 0"/>'
};
function boardIconSvg(key){return `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${BOARD_ICON_PATHS[key]||""}</svg>`;}
function tileIconKey(t){if(!t)return "";if(t.type==="station")return "airport";if(t.type==="util")return Number(t.id)===12?"power":"water";if(t.type==="tax")return "tax";if(t.type==="chance")return "chance";if(t.type==="chest")return "chest";return "";}
function boardTileLabel(t){
if(!t)return "";
const map=BOARD_SHORT_EN;
return map[t.id]||tileLabel(t);
}
function tileLabel(t){return tileEN[t.id]||t.name;}
function playerLabel(p){
  if(!p)return "—";
  if(p.human)return p.name||"Player";
  const names=BOT_NAMES_EN;
  return names[p.id-1]||p.name||`Bot ${p.id}`;
}
function cardLabel(c){return String(c.en||c.t||"").replace("{goLand}","$"+goLandingBonus()).replace("{goPass}","$"+goPassBonus());}
function escapeHtml(v){return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;"}[c]));}
/* Still in play. `left` counts as out alongside `bankrupt`: a player who closed
   the game is no longer an opponent, and several callers - the winner check,
   the trade partner picker, the auction bidder pool - are all asking "who can
   still compete", where a departed client must not appear. Keeping the two
   flags separate still matters for display and for restoring the game. */
function alive(){return players.filter(p=>p&&!p.bankrupt&&!p.left);}
function currentPlayer(){return players[turn]||null;}
function validRun(id){return id===runId;}
function scheduleFrame(fn){
  const id=requestAnimationFrame(ts=>{animationFrames.delete(id);fn(ts);});
  animationFrames.add(id);return id;
}
function cancelFrames(){animationFrames.forEach(id=>cancelAnimationFrame(id));animationFrames.clear();for(const slot of [...walkTimers])cancelWalkFrame(slot);}
/* Frame clock for walks that decide game state, not just pixels.

   requestAnimationFrame is the right clock for a walk: it is synced to the
   display and it stops when there is nothing to draw. But it is stopped
   outright in a background tab, and playing with a friend means the game is
   very often in a tab that nobody is looking at. The walk then never advanced
   at all: the piece was placed at its starting tile, the host's arrival event
   arrived and snapped it to the destination, and the other player saw exactly
   the teleport this was supposed to prevent.

   So a walk falls back to a timer while the document is hidden. Browsers
   throttle background timers to roughly once a second, which nobody can see
   happen - but it lets the walk run to its end and land on the right tile, so
   the board is correct the moment the tab is looked at again. When the tab
   comes back, the next frame resumes the same walk and, because walks measure
   elapsed time rather than counting frames, it simply continues. */
const walkTimers=new Set();
function scheduleWalkFrame(fn,delayMs){
  const slot={raf:null,timer:null,done:false};
  const fire=()=>{
    if(slot.done)return;
    cancelWalkFrame(slot);
    fn(performance.now());
  };
  const wait=delayMs!=null?delayMs:(document.hidden?60:250);
  // A tab may become hidden after a frame was requested. The fallback races
  // the frame once, so visibility changes cannot strand a gameplay callback.
  if(!document.hidden)slot.raf=requestAnimationFrame(fire);
  slot.timer=setTimeout(fire,wait);
  walkTimers.add(slot);
  return slot;
}
function cancelWalkFrame(slot){
  if(!slot)return;
  slot.done=true;cancelAnimationFrame(slot.raf);clearTimeout(slot.timer);
  walkTimers.delete(slot);
}
function cancelBotTimers(){botTimers.forEach(id=>clearTimeout(id));botTimers.clear();}
