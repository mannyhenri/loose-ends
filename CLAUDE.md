# Loose Ends — working rules

Loose Ends is a detective game for the browser, written in TypeScript. A deterministic
simulation of a city of 300 residents produces crimes that are never scripted, a case
solver proves which of them make fair mysteries, and the game is drawn entirely in
vector graphics made by code. It is an original game in the spirit of 1980s police
adventure games; it copies nothing from any existing game.

The step-by-step plan is in `docs/Loose_Ends_Build_Guide.docx`; progress is in
`PROGRESS.md`; fixed design choices are in `docs/DESIGN.md`.

## Rules

- One step at a time. Write the tests first. A step is done only when its tests and all
  earlier tests pass. Never weaken or skip a test to make it pass.
- No AI or machine learning anywhere. The game uses simulation, rules and logic only.
- The `sim`, `cases` and `solver` packages are deterministic and have no graphics: no
  `Math.random`, no clock, no browser APIs. The same seed must always give the same world
  hash. If a change alters existing world hashes, say so in the summary.
- Nothing is invented after the fact. Every trace, memory, statement and clue links back
  to the simulation event that produced it.
- Everything on screen is drawn by code: no image, 3D model, font or audio files. The
  game has no sound, and all dialogue is text.
- Check anything visual by taking screenshots and comparing them with the reference
  images in `docs/design`.
- Report only numbers that were measured, including the true rejection rate of cases.
- No internet; use only packages the package mirror has. If a package is missing, write
  the part yourself.
- Every step must be viewable and testable in the browser. Run `npm run dev`
  (http://localhost:4747) and extend the viewer so the step's new behaviour can be seen
  and tried there; check it with a screenshot before calling the step done.
- After each step: update PROGRESS.md, commit, run
  `git bundle create handoff/loose-ends-latest.bundle --all`, and reply with the test
  results plus a 3-line plain-English summary.
- If stuck after three attempts, stop and explain the problem simply.

## Layout

npm workspaces, one package per concern under `packages/`:

| package    | role                                                          | may use            |
|------------|---------------------------------------------------------------|--------------------|
| `sim`      | world state, clock, RNG, city, residents, routines, weather   | nothing external   |
| `cases`    | evidence model and case builder                               | `sim`              |
| `solver`   | reasoning engine and independent checker                      | `sim`              |
| `render`   | WebGL vector renderer, style constants, stroke fonts          | browser            |
| `game`     | player, investigation, interviews, board, accusation          | all of the above   |
| `app`      | browser entry point                                           | `game`, `render`   |
| `headless` | command-line tools (run worlds, export SVG, batch cases)      | `sim`, `cases`, `solver`, Node |

## Commands

- `npm test` — run every test (vitest).
- `npm run typecheck` — type-check all packages.
- `npm run headless -- run --seed 1 --days 60` — simulate a world, print hash and time.
- `npm run headless -- map --seed 1 --out out/city-1.svg` — export the city map.
- `npm run dev` — open the game in the browser at http://localhost:4747
  (`?seed=N` picks the city, `?t=TICK` the start time; screens `#title`, `#map`,
  `#street`, `#building?b=ID`, `#room?room=ID`; the dot-map debug viewer is
  `/viewer.html`). Screens only read the sim.

## Determinism conventions

- All randomness comes from `Rng` in `packages/sim/src/rng.ts`. Each subsystem forks its
  own stream by label (`rng.fork("city")`) so adding a subsystem never shifts another's
  numbers.
- Integer ticks only (1 tick = 5 minutes). No floating-point values are fed into the world
  hash without being quantised first.
- Iterate maps and sets in insertion order only; never sort with a comparator that can
  return 0 for distinct items unless ties are broken by id.
- `packages/sim/test/purity.test.ts` scans `sim`, `cases` and `solver` source for banned
  APIs (`Math.random`, `Date`, `performance`, `window`, `document`, ...).
