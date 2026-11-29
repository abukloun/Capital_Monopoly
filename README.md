# Capital Monopoly

A Monopoly-style board game that runs in a browser with no build step, no
bundler and no install. Open `index.html` and play.

It has a 2D board, a real 3D board, bots you can actually play against, and
multiplayer over the network.

<!-- Screenshots: add yours here. Two files, side by side:
     ![2D board](docs/screenshot-2d.png)
     ![3D board](docs/screenshot-3d.png) -->

## Play it

Clone, then open the file:

```bash
git clone https://github.com/abukloun/Capital_Monopoly.git
open Capital_Monopoly/index.html
```

`index.html` runs straight from the filesystem. There is nothing to build and
nothing to install. If you prefer a server, any static one will do:

```bash
cd Capital_Monopoly && python3 -m http.server 8000
```

three.js ships in `vendor/` (MIT, see `vendor/three.LICENSE`), so the 3D dice
and the 3D board work offline. Public CDNs are only a fallback.

## What is in it

**Play against bots** — 2 to 8 players, eight bot personalities that behave
differently rather than just picking differently:

| | | |
|---|---|---|
| Anna · Investor | Mark · Aggressor | Irina · Strategist |
| Oleg · Trader | Elena · Conservative | Timur · Builder |
| Sofia · Rail Strategist | Victor · Deal Maker | |

They hold cash back, chase monopolies, bid up properties they need, and go for
rail sets.

**Multiplayer** — create a room, share the 6-character code, or join by one.
Runs on Supabase realtime, so it works across devices and browsers. A refresh
does not lose your seat: the same tab rejoins the room and the host restores
the last state.

**2D and 3D** — the same game, the same rules, the same turn system and the
same multiplayer sync in both. The 2D/3D button in the top bar switches
renderers at any time, including mid-game. In 3D you can drag to orbit, scroll
or pinch to zoom, and click a tile to open the same property window.

**Trading** — with bots, open Trade on your turn before rolling. In multiplayer
you can offer properties and cash to another player, the host approves, and the
target accepts or declines.

**English UI** — this build ships English only. The Russian translation layer is
still in the repository history: restore the bilingual `index.html` with
`git checkout 52d2447 -- index.html`.

## Controls

| | |
|---|---|
| `Space` or `R` | roll the dice |
| `P` | pause / resume (the game also pauses when the tab is hidden) |
| `Esc` | close a property window — trade offers must be accepted or declined |

Clicking a property on the board, or its coloured chip in the players panel,
opens the build / sell / mortgage menu.

Developer tools (the ` or ё key) only exist in a copy opened from disk or from
`localhost`, and never in a multiplayer room.

## Sound

Music and sound effects have separate volume controls, both on a perceptual
fader, and both remember your last choice.

Browsers refuse to autoplay audio before you interact with the page, so the
theme starts on your first click anywhere. That is the browser's rule, not
something the page can work around.

## Saving

Single-player games save automatically at the start of every turn, and when you
press Save. Pick up where you left off with "Continue game" on the main menu.
Multiplayer hides Save, since the host owns the state.

## Deploying

The game sits at the repository root, so **GitHub Pages needs no build at all**:
Settings → Pages → Source → *Deploy from a branch* → `main` / `/ (root)`. It
will be live at `https://abukloun.github.io/Capital_Monopoly/`, and every push
to `main` republishes it.

`vercel.json` is also set up, with cache headers so the audio is not
re-downloaded. Any static host works just as well — point it at the repository
root.

## How it is built

There is still no build step: `index.html` is markup only and loads plain
scripts and stylesheets in order.

| Folder | What is in it |
|---|---|
| `css/` | `capital.css` (the main styles), `board-2d.css` (the 2D board look) |
| `js/core/` | constants, game state, room rules, board tiles and cards |
| `js/engine/` | rules: rent, turns and movement, debt, auctions, cards, trading, saves |
| `js/bots/` | bot personalities and bot trading |
| `js/net/` | multiplayer: sessions, Supabase transport, signed messages, remote dialogs |
| `js/render/` | the 3D board, 3D dice and effects |
| `js/ui/` | 2D board, dialogs, settings window, tutorial, profile, game speed |
| `js/audio/` | music and sound effects |
| `js/app/` | `boot.js` (menu buttons) and `main.js` (start-up, keyboard, `window.Capital`) |
| `vendor/` | three.js and the Supabase client, pinned |

The game scripts are classic scripts, not modules: they share one global scope,
in the order `index.html` lists them. Code that runs while a file loads may only
use what earlier files declare; code inside functions can use anything. Keep
that order when adding a file.

Multiplayer uses Supabase Realtime with signed messages, plus the `rooms`,
`room_members` and `room_keys` tables (see `supabase/README.md`); fonts load
from Google Fonts. The 2D bot game does not need the multiplayer service.

## Regression checks

`tests/rules.mjs` checks the rules offline — rent, GO, doubles and Jail, taxes
and the Vacation pot, building and mortgage limits, bankruptcy, every card — and
then lets the bots play alone for 45 seconds to catch stalls. It needs no server,
no Supabase and no network:

```bash
npm install --no-save playwright
npx playwright install chromium
node tests/rules.mjs
```

The multiplayer suite below is separate and talks to the real Supabase project.


`tests/stability.mjs` runs Chromium with Playwright against a local HTTP server.
It exercises real Supabase rooms with separate browser contexts, including rent
feedback in 2D/3D, auctions, reconnects, restored purchase/debt dialogs, host
migration, and cleanup when a new game starts. It creates temporary test rooms.

```bash
npm install --no-save playwright
node tests/stability.mjs
```

The game files are served from disk, so no local server is needed. It also
checks that forged actions and forged host snapshots are dropped.

Set `CHROME_PATH` for another Chromium installation, `GAME_URL` to test a running
server instead, or `PLAYWRIGHT_MODULE` for an external Playwright installation.

## Licence

MIT. See [LICENSE](LICENSE).
