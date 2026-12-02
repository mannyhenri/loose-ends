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

All of it is drawn by code: no image, model, font or audio files. No sound.

## Derived conventions (sim)

- Calendar starts on **Monday 3 October 1949** (an invented year in an invented city;
  used only for weekday, daylight and season). Day 0 starts at midnight.
- City latitude for sun calculations: **41° N**.
- Distances in metres. Walking speed 1.3 m/s, tram 6 m/s plus waits, car 9 m/s in town.
