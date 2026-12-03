import { describe, expect, it } from "vitest";
import {
  dateOf, dayOfWeek, isPayday, isMarketDay, formatDate,
  sunTimes, sunElevation, skyLux, outdoorLux, roomLux, lampsOnAt,
  generateWeather, createWorld, runWorld, lightLevel,
  TICKS_PER_DAY, TICKS_PER_HOUR, type Weather,
} from "@loose-ends/sim";

const CLEAR: Weather = { kind: "clear", rain: 0, fog: 0, wind: 3, cloud: 10 };
const OVERCAST: Weather = { kind: "cloudy", rain: 0, fog: 0, wind: 5, cloud: 90 };
const LIGHT_RAIN: Weather = { kind: "rain", rain: 20, fog: 0, wind: 6, cloud: 100 };
const HEAVY_RAIN: Weather = { kind: "rain", rain: 90, fog: 0, wind: 12, cloud: 100 };
const FOG: Weather = { kind: "fog", rain: 0, fog: 80, wind: 1, cloud: 100 };

describe("calendar", () => {
  it("starts on Monday 3 March 1947 and runs through the months", () => {
    expect(dateOf(0)).toEqual({ year: 1947, month: 3, day: 3 });
    expect(dayOfWeek(0)).toBe(0);
    expect(dateOf(29)).toEqual({ year: 1947, month: 4, day: 1 });
    expect(dateOf(59)).toEqual({ year: 1947, month: 5, day: 1 });
    expect(formatDate(14 * TICKS_PER_HOUR + 6 * TICKS_PER_DAY)).toBe("Sunday 9 March 1947, 2:00 PM");
  });

  it("has weekly paydays on Fridays, monthly paydays on the last weekday, and market days", () => {
    expect(isPayday(4, "weekly")).toBe(true); // Friday 7 March
    expect(isPayday(3, "weekly")).toBe(false);
    expect(isPayday(28, "monthly")).toBe(true); // Monday 31 March 1947
    expect(isPayday(27, "monthly")).toBe(false);
    expect(isPayday(58, "monthly")).toBe(true); // Wednesday 30 April 1947
    expect(isMarketDay(2)).toBe(true); // Wednesday
    expect(isMarketDay(5)).toBe(true); // Saturday
    expect(isMarketDay(0)).toBe(false);
  });
});

describe("the sun at 41° N (local solar time, ±10 minutes)", () => {
  // Day numbers from 3 March 1947: 18 = 21 March, 110 = 21 June, 293 = 21 December.
  it.each([
    [18, 6 * 60 + 4, 18 * 60 + 12], // equinox: ~12h08 of daylight with refraction
    [110, 4 * 60 + 30, 19 * 60 + 33], // midsummer: ~15h03
    [293, 7 * 60 + 20, 16 * 60 + 38], // midwinter: ~9h18
  ])("day %i rises and sets on time", (day, rise, set) => {
    const s = sunTimes(day);
    expect(Math.abs(s.sunrise - rise)).toBeLessThanOrEqual(10);
    expect(Math.abs(s.sunset - set)).toBeLessThanOrEqual(10);
  });

  it("is highest at solar noon and below the horizon at midnight", () => {
    expect(sunElevation(18, 12 * 60)).toBeGreaterThan(47);
    expect(sunElevation(18, 12 * 60)).toBeLessThan(51);
    expect(sunElevation(18, 0)).toBeLessThan(-40);
  });
});

describe("light levels: 30 hand-checked situations", () => {
  // [description, lux, min, max]
  const noon = 12 * 60;
  const cases: [string, () => number, number, number][] = [
    ["clear noon, open sky", () => skyLux(50, CLEAR), 60000, 110000],
    ["overcast noon", () => skyLux(50, OVERCAST), 8000, 30000],
    ["light rain noon", () => skyLux(50, LIGHT_RAIN), 5000, 25000],
    ["heavy rain noon", () => skyLux(50, HEAVY_RAIN), 1000, 10000],
    ["fog noon", () => skyLux(50, FOG), 2000, 20000],
    ["clear, sun 5° up", () => skyLux(5, CLEAR), 2000, 15000],
    ["clear, sun at horizon", () => skyLux(0, CLEAR), 200, 1000],
    ["clear, civil dusk (-3°)", () => skyLux(-3, CLEAR), 10, 150],
    ["clear, end of civil twilight (-6°)", () => skyLux(-6, CLEAR), 1, 10],
    ["clear night (-20°)", () => skyLux(-20, CLEAR), 0, 0.2],
    ["heavy rain at dusk is darker than clear dusk", () => skyLux(-3, HEAVY_RAIN) / skyLux(-3, CLEAR), 0, 0.3],
    ["downtown street at midnight, lamps on", () => outdoorLux({ sky: skyLux(-40, CLEAR), lamps: true, district: "downtown", weather: CLEAR }), 10, 25],
    ["residential street at midnight", () => outdoorLux({ sky: skyLux(-40, CLEAR), lamps: true, district: "residential", weather: CLEAR }), 4, 12],
    ["industrial street at midnight", () => outdoorLux({ sky: skyLux(-40, CLEAR), lamps: true, district: "industrial", weather: CLEAR }), 1, 5],
    ["waterfront street at midnight", () => outdoorLux({ sky: skyLux(-40, CLEAR), lamps: true, district: "waterfront", weather: CLEAR }), 1, 6],
    ["entertainment street at midnight (neon)", () => outdoorLux({ sky: skyLux(-40, CLEAR), lamps: true, district: "entertainment", weather: CLEAR }), 15, 35],
    ["fog dims a lamp-lit street", () => outdoorLux({ sky: 0, lamps: true, district: "downtown", weather: FOG }) / outdoorLux({ sky: 0, lamps: true, district: "downtown", weather: CLEAR }), 0.3, 0.8],
    ["midnight street, lamps off (failure)", () => outdoorLux({ sky: skyLux(-40, CLEAR), lamps: false, district: "downtown", weather: CLEAR }), 0, 0.2],
    ["noon street: lamps add nothing noticeable", () => outdoorLux({ sky: skyLux(50, CLEAR), lamps: false, district: "downtown", weather: CLEAR }) / skyLux(50, CLEAR), 0.99, 1.01],
    ["room, 2 windows, clear noon, lamp off", () => roomLux({ sky: skyLux(50, CLEAR), windows: 2, type: "living", lightOn: false, streetLamps: false }), 500, 3000],
    ["room, 2 windows, heavy rain noon, lamp off", () => roomLux({ sky: skyLux(50, HEAVY_RAIN), windows: 2, type: "living", lightOn: false, streetLamps: false }), 20, 300],
    ["room, no windows, lamp off", () => roomLux({ sky: skyLux(50, CLEAR), windows: 0, type: "storeroom", lightOn: false, streetLamps: false }), 0, 0.01],
    ["living room at night, lamp on", () => roomLux({ sky: 0, windows: 2, type: "living", lightOn: true, streetLamps: true }), 50, 200],
    ["bedroom at night, asleep, lamp off, streetlight through curtains", () => roomLux({ sky: 0, windows: 1, type: "bedroom", lightOn: false, streetLamps: true }), 0.05, 2],
    ["office at night, lamp on", () => roomLux({ sky: 0, windows: 3, type: "office", lightOn: true, streetLamps: true }), 250, 600],
    ["bar at night: dim", () => roomLux({ sky: 0, windows: 2, type: "barroom", lightOn: true, streetLamps: true }), 30, 120],
    ["shop by day with lights on is bright", () => roomLux({ sky: skyLux(40, OVERCAST), windows: 3, type: "shopfloor", lightOn: true, streetLamps: false }), 400, 1500],
    ["interview room under its lamp", () => roomLux({ sky: 0, windows: 1, type: "interview", lightOn: true, streetLamps: true }), 150, 500],
    ["lamps are on at midnight", () => (lampsOnAt(18, 0, CLEAR) ? 1 : 0), 1, 1],
    ["lamps are off at noon even in heavy rain", () => (lampsOnAt(18, noon, HEAVY_RAIN) ? 1 : 0), 0, 0],
  ];
  it("has exactly 30 cases", () => expect(cases).toHaveLength(30));
  it.each(cases)("%s", (_name, f, lo, hi) => {
    const v = f();
    expect(v).toBeGreaterThanOrEqual(lo);
    expect(v).toBeLessThanOrEqual(hi);
  });
  it("lamps come on earlier on a dark rainy evening than a clear one", () => {
    const first = (w: Weather) => {
      for (let m = 16 * 60; m < 21 * 60; m++) if (lampsOnAt(18, m, w)) return m;
      return -1;
    };
    expect(first(HEAVY_RAIN)).toBeLessThan(first(CLEAR));
    expect(first(CLEAR)).toBeGreaterThan(sunTimes(18).sunset - 30);
    expect(first(CLEAR)).toBeLessThan(sunTimes(18).sunset + 30);
  });
});

describe("weather", () => {
  const HOURS = 60 * 24;
  it("is deterministic per seed", () => {
    expect(generateWeather(4, 60)).toEqual(generateWeather(4, 60));
    expect(generateWeather(4, 60)).not.toEqual(generateWeather(5, 60));
  });

  it("follows plausible sequences over 60 days (40 seeds)", () => {
    let fogSeeds = 0;
    for (let seed = 0; seed < 40; seed++) {
      const w = generateWeather(seed, 60);
      expect(w).toHaveLength(HOURS);
      const rainy = w.filter((h) => h.rain > 0).length / HOURS;
      expect(rainy, `seed ${seed}`).toBeGreaterThan(0.06);
      expect(rainy, `seed ${seed}`).toBeLessThan(0.4);
      let episodes = 0, runs = 0, runLen = 0, fogHours = 0, morningFog = 0;
      for (let i = 0; i < HOURS; i++) {
        const h = w[i]!, prev = w[i - 1];
        // no leap from dry to a downpour, and intensity changes gradually
        if (prev) {
          expect(Math.abs(h.rain - prev.rain), `seed ${seed} hour ${i}`).toBeLessThanOrEqual(35);
          if (prev.rain === 0 && h.rain > 0) (episodes++, expect(h.rain, `seed ${seed} hour ${i}`).toBeLessThanOrEqual(40));
          if (prev.kind !== h.kind) (runs++);
          expect(Math.abs(h.wind - prev.wind), `seed ${seed} hour ${i}`).toBeLessThanOrEqual(6);
        }
        runLen++;
        if (h.kind === "fog") {
          fogHours++;
          expect(h.wind, `seed ${seed} hour ${i}`).toBeLessThanOrEqual(5);
          if (i % 24 < 11) morningFog++;
        }
        if (h.kind === "rain") expect(h.rain).toBeGreaterThan(0);
        else expect(h.rain).toBe(0);
        expect(h.cloud).toBeGreaterThanOrEqual(0);
        expect(h.cloud).toBeLessThanOrEqual(100);
      }
      expect(episodes, `seed ${seed}`).toBeGreaterThanOrEqual(4);
      expect(HOURS / (runs + 1), `seed ${seed} mean spell`).toBeGreaterThan(3);
      if (fogHours > 0) {
        fogSeeds++;
        expect(morningFog / fogHours, `seed ${seed}`).toBeGreaterThan(0.7);
      }
      // the whole range of rain strengths shows up
      expect(w.some((h) => h.rain > 0 && h.rain <= 30), `seed ${seed} light`).toBe(true);
      expect(w.some((h) => h.rain >= 60), `seed ${seed} heavy`).toBe(true);
    }
    expect(fogSeeds).toBeGreaterThan(30);
  });
});

describe("weather in the world", () => {
  it("is part of the world and its hash", () => {
    const a = createWorld(12);
    expect(a.weather.at(0)).toBeDefined();
    expect(runWorld(12, 3).hash()).toBe(runWorld(12, 3).hash());
    const lampEvents = [...runWorld(12, 3).log.all()].filter((e) => e.kind === "lamps_on" || e.kind === "lamps_off");
    expect(lampEvents.length).toBe(6);
  });

  it("gives every outdoor place and room a light level now", () => {
    const w = createWorld(2);
    w.runUntil(TICKS_PER_DAY + 23 * TICKS_PER_HOUR); // Tuesday 11 p.m.
    for (const e of w.city.edges) expect(lightLevel(w, `street:${e.id}`)).toBeGreaterThan(0);
    let lit = 0, dark = 0;
    for (const r of w.city.rooms) {
      const v = lightLevel(w, `room:${r.id}`);
      expect(v).toBeGreaterThanOrEqual(0);
      v > 20 ? lit++ : dark++;
    }
    expect(lit).toBeGreaterThan(20);
    expect(dark).toBeGreaterThan(lit);
    // a room with someone awake in it at night has its light on
    for (const r of w.city.rooms) {
      const awake = [...w.life.peopleIn(r.id)].some((p) => w.life.activityOf(p) !== "sleep");
      if (awake) expect(lightLevel(w, `room:${r.id}`), `room ${r.id}`).toBeGreaterThan(20);
    }
  });

  it("behaviour measurably changes in rain", () => {
    const w = runWorld(3, 60);
    const outings = new Map<number, number>(); // hour -> optional outings
    let walks = 0, umbrellaWalks = 0, owners = 0;
    for (const e of w.log.ofKind("depart")) {
      const purpose = String(e.data!.purpose);
      const hour = Math.floor(e.tick / TICKS_PER_HOUR);
      if (["stroll", "visit", "errand"].includes(purpose)) outings.set(hour, (outings.get(hour) ?? 0) + 1);
      if (w.weather.at(e.tick).rain >= 30 && e.data!.mode === "walk") {
        walks++;
        if (w.life.ownsUmbrella(e.people[0]!)) (owners++, e.data!.umbrella && umbrellaWalks++);
        else expect(e.data!.umbrella).toBeFalsy();
      }
      if (w.weather.at(e.tick).rain === 0) expect(e.data!.umbrella).toBeFalsy();
    }
    let dryH = 0, dryN = 0, wetH = 0, wetN = 0;
    for (let h = 0; h < 60 * 24; h++) {
      if (h % 24 < 9 || h % 24 >= 20) continue;
      const r = w.weather.at(h * TICKS_PER_HOUR).rain;
      const n = outings.get(h) ?? 0;
      if (r === 0) (dryH++, (dryN += n));
      else if (r >= 50) (wetH++, (wetN += n));
    }
    const dryRate = dryN / dryH, wetRate = wetN / wetH;
    console.log(`optional outings per hour, 9-20h: dry ${dryRate.toFixed(2)} (${dryH} h), heavy rain ${wetRate.toFixed(2)} (${wetH} h)`);
    console.log(`umbrellas: ${umbrellaWalks}/${owners} walking owners in rain; ${walks} walks in rain`);
    expect(wetH).toBeGreaterThan(5);
    expect(wetRate).toBeLessThan(dryRate * 0.6);
    expect(umbrellaWalks / owners).toBeGreaterThan(0.95);
  });
});
