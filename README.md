# Ember Coast — Sunset Ring Run

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/Net396/ember-coast-flight/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/Net396/ember-coast-flight/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

An original arcade flight game for the browser. Pilot the little orange
*Ember* over a low-poly island archipelago at sunset: thread every glowing
ring before fuel and daylight run out, then bring her home to the lit runway.

![cover](screenshots/1-title.jpg)

## Play

Serve the `game/` folder with any static server and open it in desktop Chrome
(no network needed — every asset is generated in code):

```sh
node serve.ts        # then open http://localhost:8080
```

## Controls

| Input | Action |
| --- | --- |
| ← → / A D / mouse | bank and turn |
| ↑ / ↓ | climb / dive |
| W / S, Shift / Ctrl, mouse wheel | throttle |
| Space | boost (burns extra fuel) |
| C | chase ⇄ cockpit view |
| P | pause |
| R | restart level |
| M | mute |

## The game

- Chase and cockpit views over recognisable terrain: islands, pine forests,
  harbour houses, a lighthouse with a sweeping beam, and a lit home runway.
- Full HUD: compass tape with heading, speed and altitude tapes, power and
  attitude gauges, daylight timer, fuel, score, combo, and a target marker.
- Three ring courses of rising difficulty — rings shrink, the clock tightens,
  and a west wind picks up from level 2.
- Rings pay out score, combo multipliers, extra daylight and a sip of fuel.
  Finish the course and land gently on the runway for time + fuel bonuses;
  hit the hillside or ditch in the sea and the run ends.
- Sound is synthesised with WebAudio (engine, ring chimes, touchdown) — no
  audio files.

## Layout

- `game/` — the static game (`index.html` + `src/game.js`, no build step)
- `screenshots/` — renders of the game itself (`?demo=1&scene=1..4` seeds them)
- `main.ts` — hands the entry in (copies `game/` + `screenshots/`, writes the dossier)
- `vendor/makefun-game.ts` — the make.fun kit library, unchanged

MIT licensed.
