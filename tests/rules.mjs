// Offline rule tests: no server, no Supabase, no network.
//
//   npm install --no-save playwright
//   npx playwright install chromium     (once, if no browser is installed)
//   node tests/rules.mjs
//
// The game files are served to the browser straight from disk through
// Playwright's request interception, and a test hook is spliced into the
// served copy of js/app/main.js only. The game itself never contains the hook.
// Set CHROME_PATH to use another Chromium, PLAYWRIGHT_MODULE for an external
// Playwright install, and SOAK_MS to change the length of the bot soak test.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const modulePath = process.env.PLAYWRIGHT_MODULE;
const { chromium } = await import(modulePath ? pathToFileURL(modulePath).href : 'playwright');

const ORIGIN = 'http://capital.test';
const MARKER = '\nwindow.Capital={';
const HOOKED = '/js/app/main.js';
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.png': 'image/png', '.svg': 'image/svg+xml' };

const hook = `window.__t={
  get players(){return players;},TILES,STATES,CHANCE_CARDS,CHEST_CARDS,HOUSE_COST,
  get state(){return state;},set state(v){state=v;},
  get turn(){return turn;},set turn(v){turn=v;},
  get roll(){return lastRollTotal;},set roll(v){lastRollTotal=v;},
  get pot(){return freeParkingPotAmount;},set pot(v){freeParkingPotAmount=v;},
  get settings(){return gameSettings;},defaults:()=>({...GAME_SETTINGS_DEFAULTS}),
  get modalKind(){return modalKind;},get totalTurns(){return totalTurns;},get extra(){return extraTurnPending;},
  get deck(){return cardDecks;},
  applySettings:applyGameSettings,sanitize:sanitizeGameSettings,
  calcRent,canBuildHouse,canBuildHotel,canMortgage,isTradable,hasMonopoly,
  awardGoReward,cardLabel,requirePayment,declareBankruptcy,checkBankrupt,botRaiseCash,
  resolveRoll,beginTurnRoll,onTileLand,sendToJail,applyCard,drawFromDeck,resetCardDecks,useJailCard,
  clearModal,cancelBotTimers,scheduleBotAction,beginBotTurn,setGameSpeed,startGame,
  personalityForBot,maybeEndGame,
  reset(){
    cancelBotTimers();cancelFrames();clearModal();
    gameSettings={...GAME_SETTINGS_DEFAULTS};freeParkingPotAmount=0;extraTurnPending=false;fastPace=false;
    TILES.forEach(t=>{if("owner" in t){t.owner=null;t.mortgaged=false;}if(t.type==="prop"){t.houses=0;t.hotel=false;}});
    players.forEach(p=>Object.assign(p,{human:true,money:1500,pos:0,inJail:false,jailAttempts:0,getOutCards:0,jailCardDecks:[],doubles:0,bankrupt:false,left:false}));
    resetCardDecks();turn=0;lastRollTotal=7;state=STATES.WAITING_FOR_ROLL;
  }
};`;

const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
// Nothing in these tests may touch the network.
await context.route('**/*', route => {
  const url = new URL(route.request().url());
  if (url.origin !== ORIGIN) return route.abort();
  const file = path.join(ROOT, decodeURIComponent(url.pathname));
  if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return route.fulfill({ status: 404, body: '' });
  let body = fs.readFileSync(file);
  if (url.pathname === HOOKED) {
    const html = body.toString('utf8');
    assert.ok(html.includes(MARKER), 'test hook marker missing from ' + HOOKED);
    body = html.replace(MARKER, '\n' + hook + MARKER);
  }
  return route.fulfill({ body, contentType: TYPES[path.extname(file)] || 'application/octet-stream' });
});

const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', e => pageErrors.push(e.message));
await page.goto(ORIGIN + '/index.html');
await page.waitForFunction(() => !!window.__t);
await page.evaluate(() => { __t.startGame(1500); });

let failed = 0, passed = 0;
async function test(name, fn) {
  try {
    await page.evaluate(() => __t.reset());
    await fn();
    passed++; console.log('PASS', name);
  } catch (e) {
    failed++; console.log('FAIL', name, '\n   ', e.message.split('\n').join('\n    '));
  }
}
const run = fn => page.evaluate(fn);
const wait = ms => new Promise(r => setTimeout(r, ms));

/* ---------- Rent ---------- */
await test('street rent: base, monopoly x2, houses, hotel, mortgaged', async () => {
  const r = await run(() => {
    const [rio, sao] = [__t.TILES[1], __t.TILES[3]];
    rio.owner = 1; const base = __t.calcRent(rio);
    sao.owner = 1; const mono = __t.calcRent(rio);
    __t.applySettings({ ...__t.settings, doubleRentOnMonopoly: false }); const monoOff = __t.calcRent(rio);
    __t.applySettings({ ...__t.settings, doubleRentOnMonopoly: true });
    const houses = [1, 2, 3, 4].map(n => { rio.houses = n; return __t.calcRent(rio); });
    rio.houses = 0; rio.hotel = true; const hotel = __t.calcRent(rio);
    rio.hotel = false; rio.mortgaged = true; const mortgaged = __t.calcRent(rio);
    return { base, mono, monoOff, houses, hotel, mortgaged };
  });
  assert.deepEqual(r, { base: 2, mono: 4, monoOff: 2, houses: [10, 30, 90, 160], hotel: 250, mortgaged: 0 });
});

await test('airport rent 25/50/100/200, mortgaged airports do not count', async () => {
  const r = await run(() => {
    const ids = [5, 15, 25, 35], out = [];
    ids.forEach(id => { __t.TILES[id].owner = 2; out.push(__t.calcRent(__t.TILES[5])); });
    __t.TILES[35].mortgaged = true; out.push(__t.calcRent(__t.TILES[5]));
    return out;
  });
  assert.deepEqual(r, [25, 50, 100, 200, 100]);
});

await test('utility rent 4x dice, 10x with both', async () => {
  const r = await run(() => {
    __t.roll = 9; __t.TILES[12].owner = 1; const one = __t.calcRent(__t.TILES[12]);
    __t.TILES[28].owner = 1; const both = __t.calcRent(__t.TILES[12]);
    return { one, both };
  });
  assert.deepEqual(r, { one: 36, both: 90 });
});

await test('rent while owner is in Jail follows the room rule', async () => {
  const r = await run(() => {
    const t = __t.TILES[39]; t.owner = 1; __t.players[1].inJail = true;
    const on = __t.calcRent(t);
    __t.applySettings({ ...__t.settings, rentWhileInJail: false });
    return { on, off: __t.calcRent(t) };
  });
  assert.deepEqual(r, { on: 50, off: 0 });
});

await test('late-game rent boost is off by default and +25% when enabled', async () => {
  const r = await run(() => {
    const t = __t.TILES[39]; t.owner = 1; t.houses = 1;
    const def = __t.settings.lateGameRentBoost;
    // Starve the table of cash so the boost condition is met.
    __t.players.forEach(p => { p.money = 100; });
    const plain = __t.calcRent(t);
    __t.applySettings({ ...__t.settings, lateGameRentBoost: true });
    __t.state = __t.STATES.TILE_ACTION; __t.turn = 0; __t.players[0].pos = 0; __t.onTileLand(__t.players[0]);
    return { def, plain, boosted: __t.calcRent(t) };
  });
  assert.deepEqual(r, { def: false, plain: 200, boosted: 250 });
});

/* ---------- GO ---------- */
await test('GO pays the room bonus when passed and 1.5x when landed on', async () => {
  const r = await run(() => {
    const p = __t.players[0], take = (landed) => { const m = p.money; __t.awardGoReward(p, landed); return p.money - m; };
    const a = [take(false), take(true)];
    __t.applySettings({ ...__t.settings, goBonus: 400 });
    const b = [take(false), take(true)];
    __t.applySettings({ ...__t.settings, goBonus: 0 });
    const c = [take(false), take(true)];
    return { a, b, c };
  });
  assert.deepEqual(r, { a: [200, 300], b: [400, 600], c: [0, 0] });
});

await test('card texts quote the configured GO amounts', async () => {
  const r = await run(() => {
    __t.applySettings({ ...__t.settings, goBonus: 100 });
    return [__t.cardLabel(__t.CHANCE_CARDS[0]), __t.cardLabel(__t.CHANCE_CARDS[2]), __t.cardLabel(__t.CHEST_CARDS[0])];
  });
  assert.match(r[0], /\$150\b/); assert.match(r[1], /\$100\b/); assert.match(r[2], /\$150\b/);
  assert.ok(r.every(s => !s.includes('{')), 'unreplaced placeholder: ' + r.join(' | '));
});

/* ---------- Dice, doubles, jail ---------- */
await test('third double in a row sends the player to Jail without moving', async () => {
  const r = await run(() => {
    const p = __t.players[0]; p.pos = 7; p.doubles = 2; __t.state = __t.STATES.ROLLING;
    __t.resolveRoll(p, 4, 4, false);
    return { pos: p.pos, inJail: p.inJail, doubles: p.doubles, extra: __t.extra };
  });
  assert.deepEqual(r, { pos: 10, inJail: true, doubles: 0, extra: false });
});

await test('a double rolled in Jail frees the player, who moves but gets no extra turn', async () => {
  await run(() => { const p = __t.players[0]; p.pos = 10; p.inJail = true; __t.state = __t.STATES.ROLLING; __t.resolveRoll(p, 3, 3, true); });
  await page.waitForFunction(() => __t.state !== __t.STATES.MOVING && __t.state !== __t.STATES.ROLLING, null, { timeout: 15000 });
  const r = await run(() => ({ pos: __t.players[0].pos, inJail: __t.players[0].inJail, extra: __t.extra }));
  assert.deepEqual(r, { pos: 16, inJail: false, extra: false });
});

await test('failed Jail rolls 1 and 2 keep the player in Jail', async () => {
  const r = await run(() => {
    const p = __t.players[0]; p.pos = 10; p.inJail = true; __t.state = __t.STATES.ROLLING;
    __t.resolveRoll(p, 1, 2, true);
    return { pos: p.pos, inJail: p.inJail, attempts: p.jailAttempts, money: p.money };
  });
  assert.deepEqual(r, { pos: 10, inJail: true, attempts: 1, money: 1500 });
});

await test('third failed Jail roll pays the fine into the pot and moves by the roll', async () => {
  await run(() => {
    __t.applySettings({ ...__t.settings, freeParkingPot: true });
    const p = __t.players[0]; p.pos = 10; p.inJail = true; p.jailAttempts = 2; __t.state = __t.STATES.ROLLING;
    __t.resolveRoll(p, 2, 3, true);
  });
  await page.waitForFunction(() => __t.state !== __t.STATES.MOVING && __t.state !== __t.STATES.ROLLING, null, { timeout: 15000 });
  const r = await run(() => ({ pos: __t.players[0].pos, inJail: __t.players[0].inJail, pot: __t.pot }));
  assert.equal(r.inJail, false); assert.equal(r.pos, 15); assert.equal(r.pot, 50);
});

await test('Go To Jail square sends the player to Jail', async () => {
  const r = await run(() => {
    const p = __t.players[0]; p.pos = 30; __t.state = __t.STATES.TILE_ACTION; __t.onTileLand(p);
    return { pos: p.pos, inJail: p.inJail };
  });
  assert.deepEqual(r, { pos: 10, inJail: true });
});

/* ---------- Taxes and the Vacation pot ---------- */
await test('income tax: flat and percent modes; pot is paid out on Vacation', async () => {
  const r = await run(() => {
    const p = __t.players[0];
    __t.applySettings({ ...__t.settings, freeParkingPot: true });
    p.pos = 4; __t.state = __t.STATES.TILE_ACTION; __t.onTileLand(p); const flat = 1500 - p.money;
    __t.applySettings({ ...__t.settings, incomeTaxMode: 'percent', incomeTaxPercent: 10 });
    p.money = 1000; __t.state = __t.STATES.TILE_ACTION; __t.onTileLand(p); const pct = 1000 - p.money;
    const pot = __t.pot;
    p.money = 0; p.pos = 20; __t.state = __t.STATES.TILE_ACTION; __t.onTileLand(p);
    return { flat, pct, pot, collected: p.money, potAfter: __t.pot };
  });
  assert.deepEqual(r, { flat: 200, pct: 100, pot: 300, collected: 300, potAfter: 0 });
});

/* ---------- Building and mortgage ---------- */
await test('houses need the full group, no mortgage in it, and even building', async () => {
  const r = await run(() => {
    const [a, b, c] = [6, 8, 9].map(i => __t.TILES[i]);
    a.owner = 0; b.owner = 0; const partial = __t.canBuildHouse(a);
    c.owner = 0; const full = __t.canBuildHouse(a);
    c.mortgaged = true; const withMortgage = __t.canBuildHouse(a); c.mortgaged = false;
    a.houses = 1; const uneven = __t.canBuildHouse(a), evenOther = __t.canBuildHouse(b);
    __t.applySettings({ ...__t.settings, evenBuild: false }); const free = __t.canBuildHouse(a);
    __t.applySettings({ ...__t.settings, evenBuild: true });
    a.houses = 4; b.houses = 4; c.houses = 3; const hotelEarly = __t.canBuildHotel(a);
    c.houses = 4; const hotel = __t.canBuildHotel(a);
    return { partial, full, withMortgage, uneven, evenOther, free, hotelEarly, hotel };
  });
  assert.deepEqual(r, { partial: false, full: true, withMortgage: false, uneven: false, evenOther: true, free: true, hotelEarly: false, hotel: true });
});

await test('mortgage is blocked by buildings in the group and by the room rule', async () => {
  const r = await run(() => {
    const [a, b] = [__t.TILES[1], __t.TILES[3]]; a.owner = 0; b.owner = 0;
    const ok = __t.canMortgage(a);
    b.houses = 1; const blocked = __t.canMortgage(a), tradable = __t.isTradable(a); b.houses = 0;
    __t.applySettings({ ...__t.settings, mortgageEnabled: false });
    return { ok, blocked, tradable, disabled: __t.canMortgage(a) };
  });
  assert.deepEqual(r, { ok: true, blocked: false, tradable: false, disabled: false });
});

/* ---------- Payments and bankruptcy ---------- */
await test('a bot that cannot pay sells buildings, then mortgages, before going bankrupt', async () => {
  const r = await run(() => {
    const bot = __t.players[1]; bot.human = false; bot.money = 0;
    [1, 3].forEach(i => { __t.TILES[i].owner = 1; __t.TILES[i].houses = 2; });
    let settled = null; __t.requirePayment(bot, 150, 0, 'test', s => { settled = s; });
    return { settled, money: bot.money, houses: __t.TILES[1].houses + __t.TILES[3].houses, bankrupt: bot.bankrupt, creditor: __t.players[0].money };
  });
  // 4 houses at $25 each = $100, then mortgages at $30 each until $150 is covered.
  assert.equal(r.settled, true); assert.equal(r.bankrupt, false); assert.equal(r.houses, 0);
  assert.equal(r.creditor, 1650); assert.ok(r.money >= 0 && r.money < 60, 'money ' + r.money);
});

await test('bankruptcy hands over only real cash and returns every property to the bank', async () => {
  const r = await run(() => {
    const p = __t.players[1]; p.human = false; p.money = 40;
    const t = __t.TILES[39]; t.owner = 1; t.mortgaged = true; __t.TILES[37].owner = 1; __t.TILES[37].houses = 0;
    __t.declareBankruptcy(p, 0);
    return { bankrupt: p.bankrupt, money: p.money, creditor: __t.players[0].money,
      owners: [__t.TILES[37].owner, __t.TILES[39].owner], mortgaged: __t.TILES[39].mortgaged };
  });
  assert.deepEqual(r, { bankrupt: true, money: 0, creditor: 1540, owners: [null, null], mortgaged: false });
});

await test('collect-from-each card never takes money away from the collector', async () => {
  const r = await run(() => {
    const [p, broke] = [__t.players[0], __t.players[1]]; broke.human = false; broke.money = 3;
    __t.state = __t.STATES.TILE_ACTION;
    const card = __t.CHEST_CARDS.find(c => c.collectEach);
    const before = p.money; __t.applyCard(p, card);
    return { gain: p.money - before, others: __t.players.length - 1, brokeOut: broke.bankrupt };
  });
  assert.equal(r.brokeOut, true);
  assert.equal(r.gain, 10 * (r.others - 1) + 3);
});

/* ---------- Cards ---------- */
await test('a held Get Out of Jail Free card leaves the deck until it is used', async () => {
  const r = await run(() => {
    const p = __t.players[0], ci = __t.CHANCE_CARDS.findIndex(c => c.card === 'jail_free');
    __t.deck.chance = [ci, ...__t.deck.chance.filter(i => i !== ci)];
    const card = __t.drawFromDeck('chance');
    __t.state = __t.STATES.TILE_ACTION; __t.applyCard(p, card);
    const held = { cards: p.getOutCards, inDeck: __t.deck.chance.includes(ci) };
    __t.useJailCard(p);
    return { held, after: { cards: p.getOutCards, inDeck: __t.deck.chance.includes(ci) } };
  });
  assert.deepEqual(r, { held: { cards: 1, inDeck: false }, after: { cards: 0, inDeck: true } });
});

await test('every card applies without throwing', async () => {
  const r = await run(() => {
    const errors = [];
    for (const [deck, cards] of [['chance', __t.CHANCE_CARDS], ['chest', __t.CHEST_CARDS]]) {
      cards.forEach((c, index) => {
        try {
          __t.reset(); const p = __t.players[0]; p.pos = deck === 'chance' ? 7 : 2;
          __t.state = __t.STATES.TILE_ACTION; __t.applyCard(p, { ...c, deck, index });
        } catch (e) { errors.push(deck + '#' + index + ': ' + e.message); }
      });
    }
    __t.reset();
    return errors;
  });
  assert.deepEqual(r, []);
});

/* ---------- Settings ---------- */
await test('settings are clamped and unknown values fall back to defaults', async () => {
  const r = await run(() => __t.sanitize({ startingCash: 1234, goBonus: -5, jailFine: 'abc', turnTimer: 45, botDifficulty: 'insane', lateGameRentBoost: 1 }));
  assert.equal(r.startingCash, 1500); assert.equal(r.goBonus, 0); assert.equal(r.jailFine, 50);
  assert.equal(r.turnTimer, 60); assert.equal(r.botDifficulty, 'normal'); assert.equal(r.lateGameRentBoost, true);
});

/* ---------- Bots-only soak ---------- */
const SOAK_MS = Number(process.env.SOAK_MS) || 45000;
await test(`bots play on their own for ${Math.round(SOAK_MS / 1000)}s without stalling or breaking invariants`, async () => {
  await run(() => {
    __t.setGameSpeed('fast');
    __t.players.forEach((p, i) => { p.human = false; p.personality = __t.personalityForBot(i || 1); });
    __t.turn = 0; __t.state = __t.STATES.WAITING_FOR_ROLL;
    __t.scheduleBotAction(__t.players[0], () => __t.beginBotTurn(__t.players[0]), 50);
  });
  const start = await run(() => __t.totalTurns);
  let lastTurns = start, lastChange = Date.now();
  const deadline = Date.now() + SOAK_MS;
  while (Date.now() < deadline) {
    await wait(1000);
    const s = await run(() => {
      const bad = [];
      __t.players.forEach(p => { if (!Number.isFinite(p.money)) bad.push('money ' + p.id); if (p.bankrupt && p.money !== 0) bad.push('bankrupt with cash ' + p.id); });
      __t.TILES.forEach(t => {
        if (t.type !== 'prop') return;
        if ((t.houses > 0 || t.hotel) && !__t.hasMonopoly(t.owner, t.group)) bad.push('building without set ' + t.id);
        if (t.owner != null && __t.players[t.owner]?.bankrupt) bad.push('bankrupt owner ' + t.id);
      });
      return { turns: __t.totalTurns, over: __t.state === __t.STATES.GAME_OVER, bad };
    });
    assert.deepEqual(s.bad, []);
    if (s.over) break;
    if (s.turns !== lastTurns) { lastTurns = s.turns; lastChange = Date.now(); }
    assert.ok(Date.now() - lastChange < 15000, `no turn progress for 15s (stuck at turn ${s.turns})`);
  }
  // About one bot turn per two seconds at fast speed; ask for well under that.
  const minTurns = Math.max(2, Math.floor(SOAK_MS / 5000));
  assert.ok(lastTurns - start >= minTurns, `too few turns played: ${lastTurns - start} (expected at least ${minTurns})`);
  console.log('     turns played:', lastTurns - start);
  await run(() => __t.cancelBotTimers());
});

await test('no uncaught page errors', async () => { assert.deepEqual(pageErrors, []); });

await browser.close();
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
