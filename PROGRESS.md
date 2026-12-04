# Progress

Status of each step in `docs/Loose_Ends_Build_Guide.docx`. (You) steps are done by the user.

| Step | Title | Status |
|---|---|---|
| 0 | Set up the project | done |
| 1 | The clockwork | done |
| 2 | The city | done |
| 3 | The residents | done |
| 4 | Daily life | done |
| 5 | Weather, light and the calendar | done |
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

### Step 4 — done
Event-driven routines (no per-tick updates): each person decides only when an activity
ends — work shifts (incl. night and split shifts), sleep (later on Fri/Sat nights and
weekend mornings, after late shifts), meals out, errands, bars, clubs, visits to friends
and family, strolls, and lords/crew at their front. Travel along real street routes by
walking (1.05–1.3 m/s), tram (stops within 450 m, 5 min wait, 6 m/s) or car (owners,
9 m/s + 2 min). Room-level tracking with depart/arrive/sleep/wake/move/turned_away
events; meetings logged when someone joins a room holding another household. Access:
keys (home, workplace, front), public rooms during opening hours, or a host at home;
guests leave when their last host goes. Calendar: day 0 = Monday 3 March 1947.
Measured (seed 3/5): 60 days in ~1.0 s, ~240k events; weekday-only day workers at work
at 11:00 on 100% of weekdays and 0% of weekends; people in bars at 22:00: 39 on
weeknights (≈14 staff + 26 customers), 56 on weekends.

### Step 5 — done
Calendar: weekly paydays (Friday), monthly paydays (last weekday), market days (Wed, Sat).
Sun at 41° N in local solar time (NOAA approximation): sunrise 6:33 / sunset 17:52 on
day 0, 4:59 / 18:55 on day 59. Hourly seeded weather (clear, cloudy, rain building and
easing in episodes, morning fog in calm air, wind) logged as `weather` events; street
lamps switch on below 300 lux and log `lamps_on`/`lamps_off`. Light in lux for every
street (sky + lamps by district + neon, dimmed by fog) and room (daylight via windows,
lamps when someone awake is there or the business is open, street spill at night),
checked in 30 hand-built situations. Behaviour: rain dampens strolls, visits, errands and
bars, raises staying in, pushes trips to tram and car; umbrellas go up.
Measured over 40 seeds × 60 days: 19.6% rainy hours (3.0% heavy), 2.4% fog, 29.7 rain
episodes. Seed 3: optional outings 9–20h fall from 50.8/h dry to 17.7/h in heavy rain;
3383 of 3383 umbrella owners walking in rain carried one. 60 days still ~1.1 s.


### Viewing progress in the browser
`npm run dev` opens the game at http://localhost:4747 (`?seed=N` picks the city, `?t=TICK`
the start time; by default it opens on the first rainy evening of the forecast, as soon as
it is dark — 18:25 on Wednesday for seed 1). Screens,
all drawn by code in Canvas 2D from the live simulation:
- `#title` — neon LOOSE ENDS over the seed's own skyline; windows lit from `lightsOn`.
- `#map` — the travel map: real streets, river, bridges, trams, rail, landmarks, pins,
  live clock and weather; destinations with travel times worked out from the sim's routes
  and tram rule, routes drawn along real streets, opening hours from the businesses.
- `#street` — the street at night or day as in street.png / street-dawn.png: buildings
  from the city with every window tied to a real room (lit when its light is on, a
  silhouette when someone awake is in it), shopfronts, awnings, neon on bars/clubs/hotels/
  diners (on while open), lamps that switch with the sim, sky from the sun's position,
  sun-cast shadows, rain, fog, wet ground with reflections and ripples, steam grates.
  Every figure, car and tram is a resident on their real route; coats, hats, height and
  build come from their description, umbrellas from the sim. Click a person or building
  for what the sim knows; N follows someone out on foot. As in street.png the camera
  stands on the roof of the real building across the street (or, if that building is too
  tall, at one of its third-floor windows) and looks down the street with one row of
  façades filling the frame; it opens on the tallest, liveliest frontage with people
  passing, ↑/↓ jump to each street's best frontage, Tab turns round onto the same row.
  Lamps, lit windows and neon wash the walls at night.
- `#front?b=ID` — in front of a building as the detective, as in street.png: the
  camera above the far kerb looks up the street at one side's fronts (the buildings on
  that side of that straight street, in order, from `frontageOf`), the roofs across the
  road with their chimney pots in the foreground. Arrow keys or a click walk the detective
  along the pavement (Shift hurries) from one building to the next, labelled each way;
  Enter goes in through a room with a street door (`entranceOf`); a panel offers Go in /
  Wait five minutes / Back to the map. Windows lit from `lightsOn`, a silhouette when
  someone is in, lamps with light cones and pools, wet road reflections and ripples,
  striped awnings, neon while open, parked cars, and residents walking or driving along
  this street on their real trips. The map's "go there" and the cut-away's S now open it.
- `#building?b=ID` — a building cut open like a doll's house: every floor and every room
  the simulation gives it (cellars below ground), each painted by the room painter, lit or
  dark as `lightsOn` says, with the people in it now; neighbours in silhouette with their
  windows lit floor by floor. From the street: click a building twice, or press E.
- `#room?room=ID` — inside one room, side-on as in apartment.png / bar.png / office.png:
  laid out from its type, its windows and doors, and the household's means and habits
  (worn paper and an iron bed in a poor, untidy flat; panelling and a chandelier where
  there is money); the view outside its windows at this hour, rain, and the open neon
  sign nearby in its street-view colour; exactly the people the simulation has there,
  posed by activity (asleep in bed, behind the counter or desk when working, seated or
  standing otherwise). Hover a person for a name tag, click for what the sim knows.
  The detective is in the room: ← → (or a click) walk, Shift hurries; the panel offers one
  exit per real door (`exitsOf`: Through to…, Up/Down the stairs to…, Out to the street),
  Wait five minutes and Back to the map. Taking a door walks to that doorway and fades
  through to the next room, arriving at the same door. Every screen fades in.
  This pulls an early version of step 27 (interiors) forward; faces are simple until
  step 26, and simulation objects arrive with step 9.
- `/viewer.html` — the plain dot-map debug viewer.
Screenshots: docs/progress/screen-*.jpg. This pulls early versions of steps 18–25 (style,
camera, lighting, rain, figures) forward in Canvas 2D so steps 0–5 can be seen; the
guide's WebGL renderer (step 19) and the rest of those steps are still to do.
Tests: running live leaves the world hash identical to a headless run; travellers are
always on their real route; every window maps to a room on its floor of that building;
every room of seeds 1 and 2 (2,001 and 1,944) lays out with every window and door, its
essential furniture, nothing overlapping and no door blocked; the people drawn in a room
are exactly the people the simulation has there; every building lines up with its
neighbours on the same side of the same street and is entered through a room with a
street door; every room offers exactly one exit per real door, leading where that door
leads, at its doorway in the layout; walking keeps pace and stops at the ends.
World hashes unchanged (seed 1, 60 days: de9a79fa9c48c2ce).


### Painted finish (visual pass)

Every scene now gets one shared finishing pass (`render/src/post.ts`, `finish`) before its text: bloom so lamps, neon and windows glow past their edges, a brushed paint texture made from tileable noise, a cool grade in the shadows, a vignette and grain. The street front uses a closer camera, dark wet stone walls, blurred reflections on the road, and rain lit inside the lamp cones. Rooms have dark dome lamp shades and lamp reflections on the floor, and the map's city blocks are hatched like an engraving. Tests: `render/test/post.test.ts` (the noise is deterministic, smooth and tileable).
