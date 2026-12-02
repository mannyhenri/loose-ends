# Loose Ends — fixed design choices

These choices are fixed. Every later step depends on them; change one only with an
explicit decision recorded here.

| Choice | Value |
|---|---|
| Simulation tick | **5 minutes** (288 ticks per day) |
| Simulated history before play | **60 days** |
| Population | **300 residents** |
| Setting | An **invented mid-century city** (rotary telephones, trams and trains, paper records, neon, fedoras). Not a real place. |
| Evidence per case | **5 to 8 pieces** |
| Evidence pointing at the culprit | **3 or 4**; the rest point, honestly, at other people |

## Look

Defined by the three reference images in `docs/design`:

- `street.png` — the city from a high angle at night in rain: dark blue-charcoal
  buildings, amber lamp pools and windows, red and cyan neon, wet reflective streets,
  fog with distance, steam from grates, figures with umbrellas, a period car.
- `interview.png` — a side-on interior: hanging lamp with a warm cone and dust, blind
  shadows across the wall, angular flat-shaded figures, and a dialogue panel with cut
  corners, a framed portrait, serif dialogue text and choices with the selected one in cyan.
- `board.png` — the evidence board: cork in a wooden frame lit by a desk lamp, cream paper
  portrait and evidence cards, red string, one selected link glowing cyan, a torn map, a
  spiral notebook of witness statements, and a timeline with a contradiction marked in red.

Further references, for the scenes and animations of steps 18 onward. They show art
style and layout only; names and text in them are placeholders, not content.

| File | Shows | Used from step |
|---|---|---|
| `title.png` | Title screen: rooftop in rain, giant red neon logo, skyline, cut-corner menu (New case, Continue, Enter a seed, Settings) | 30, 37 |
| `office.png` | Detective's office: desk lamp, rotary phone, typewriter, blinds with neon outside; case brief on a clipboard with Take the case / Not yet; clock-and-weather badge ("Tuesday 8:15 AM - Rain") | 30 |
| `city-map.png` | Travel map on paper: river, named neighbourhoods, tram line, rail line, bridges, pins, route in cyan; destinations list with travel time and mode, opening hours | 2, 30 |
| `scene-search.png` | Searching a dark room by flashlight cone; overturned chair, papers, footprints; examined object outlined in cyan; tool bar (flashlight, magnifier, tape, powder, evidence bag) | 31 |
| `footprint.png` | Close-up measurement: tape measure, magnifier, size readout in cyan, evidence card with Add to case file | 31 |
| `hotel-register.png` | Record source: open register with handwritten rows, one row selected in cyan, clerk and key board behind | 33 |
| `timeline.png` | Notebook (people / places / hours tabs) and "The night in question" timeline: solid boxes = facts, dashed = claims, cyan = selected, red "Cannot both be true" | 34 |
| `accusation.png` | Suspect portraits in a row, accused one in cyan, the case against them as evidence cards, Make the accusation (red) / Go back | 36 |
| `debrief.png` | "Case closed — proven": high-angle city at night with culprit and victim paths as dotted lines with times, replay controls, what really happened, who lied and why | 36 |
| `apartment.png` | Shabby apartment interior: peeling wallpaper, calendar, bills marked past due, packed suitcase outlined in cyan with caption, neon through the window | 27, 31 |
| `bar.png` | Busy bar interior: piano, table lamps, smoke, neon window; a person outlined in cyan with name tag and Talk | 27, 32 |
| `street-dawn.png` | The street at dawn: pink-grey sky, wet pavement, milk truck, cyclist, shopkeeper raising an awning, pigeons, steam | 24, 28 |

All of it is drawn by code: no image, model, font or audio files. No sound.

## Derived conventions (sim)

- Calendar starts on **Monday 3 March 1947** (matching the period shown in `city-map.png`;
  used only for weekday, daylight and season). Play begins 60 days later, in early May. Day 0 starts at midnight.
- City latitude for sun calculations: **41° N**.
- Districts are the five kinds of the build guide (downtown, waterfront & rail yards,
  residential, industrial, entertainment); each district area also gets a generated
  neighbourhood name for maps, as in `city-map.png`.
- Distances in metres. Walking speed 1.3 m/s, tram 6 m/s plus waits, car 9 m/s in town.
