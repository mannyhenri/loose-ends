# Progress

Status of each step in `docs/Loose_Ends_Build_Guide.docx`. (You) steps are done by the user.

| Step | Title | Status |
|---|---|---|
| 0 | Set up the project | done |
| 1 | The clockwork | done |
| 2 | The city | done |
| 3 | The residents | done |
| 4 | Daily life | todo |
| 5 | Weather, light and the calendar | todo |
| 6 | Secrets and money | todo |
| 7 | Grudges | todo |
| 8 | Crimes that emerge | todo |
| 9 | Physical traces | todo |
| 10 | Witnesses and fading memory | todo |
| 11 | Lies and statements | todo |
| 12 | Evidence the player can find | todo |
| 13 | The case solver | todo |
| 14 | Fairness rules and the case builder | todo |
| 15 | A second opinion | todo |
| 16 | Ten thousand cases | todo |
| 17 | Solve five cases on paper (You) | todo |
| 18 | The style guide | todo |
| 19 | The vector renderer | todo |
| 20 | Light and shadow | todo |
| 21 | The city in depth | todo |
| 22 | Rain and wet streets | todo |
| 23 | Surfaces and film treatment | todo |
| 24 | Neon, lamps, vehicles and street life | todo |
| 25 | People in motion | todo |
| 26 | Faces and portraits | todo |
| 27 | Interiors | todo |
| 28 | Time of day and small movements | todo |
| 29 | Walk the city (You) | todo |
| 30 | The detective at work | todo |
| 31 | Searching a scene | todo |
| 32 | Interviews | todo |
| 33 | Records and legwork | todo |
| 34 | The notebook and the timeline | todo |
| 35 | The evidence board | todo |
| 36 | The accusation | todo |
| 37 | A city of cases | todo |
| 38 | First case and hints | todo |
| 39 | Play a full case (You) | todo |
| 40 | Difficulty levels | todo |
| 41 | Conspiracy cases | todo |
| 42 | Speed and accessibility | todo |
| 43 | The full verification run | todo |
| 44 | New players (You) | todo |
| 45 | Release 1.0 | todo |

## Notes per step

### Step 0 — done
npm-workspaces monorepo (sim, cases, solver, render, game, app, headless), TypeScript + vitest.
Rules in CLAUDE.md, fixed choices in docs/DESIGN.md, reference images in docs/design.
A purity test bans Math.random, Date, timers and Node/browser APIs in sim, cases and solver.

### Step 1 — done
sim: 5-minute ticks, sfc32 seeded RNG with named forks, binary-heap scheduler (tick, then
insertion order), frozen append-only event log with rolling hash, World with pluggable
systems and a world hash. headless: `run --seed N --days D` prints hash and time.

### Step 2 — done
Seeded city: 8×6 street grid (150 m × 120 m blocks), meandering river with 3–4 bridges,
five districts with generated neighbourhood names, rail line to a central station, three
tram lines. ~180–230 buildings with floors, rooms, doors, windows and unique addresses;
apartment and office sizes are budgeted so the city has ~230 homes and ~400–600 jobs.
Measured over 500 seeds: 216–305 dwellings, 648–948 beds, 403–597 job slots; every
building and room reachable; city generation ~2.5 ms. `headless map` exports an SVG.
Pictures: docs/progress/step2-city-seed{1,2,3}.png.

### Step 3 — done
300 residents in ~110 households: names, age, sex, appearance (height, build, hair, coat,
hat, shoe size, handedness, glasses, moustache), nine 0–100 traits, wealth, home, job with
title and shift, livelihood (wage, business, pension, dependent, racket). Relationships:
family (spouse, parent, sibling, grandparent, incl. across households), neighbours,
coworkers, friends, rivals, lovers (affairs and courting), crew and racket ties. 3–5 crime
lords, each with a front (bar, club, diner, pawnshop or warehouse), a crew of 3–5 and
protection, loans, gambling and smuggling rackets on named citizens with weekly sums.
Measured over 50 seeds: ~84 children, ~156 workers, ~8 police; ~42 of ~138 businesses
have no staff and stand empty. The city and population now feed the world hash (all
hashes changed from step 2). Homes gained a sofa bed (capacity +1) and some 3-bedroom flats
so big families fit. Test fix: an infant may be under 70 cm (bound is 45 cm for age 0).

