import { dayOfYear } from "./calendar";
import type { District, RoomType } from "./city";

/** Latitude of the city (degrees north). Clock time is local mean solar time. */
export const LATITUDE = 41;

const RAD = Math.PI / 180;

function declinationAndEot(simDay: number, minute: number): { decl: number; eot: number } {
  // NOAA fractional-year approximation.
  const g = ((2 * Math.PI) / 365) * (dayOfYear(simDay) - 1 + (minute / 60 - 12) / 24);
  const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  return { decl, eot };
}

/** Elevation of the sun's centre above the horizon, in degrees. */
export function sunElevation(simDay: number, minute: number): number {
  const { decl, eot } = declinationAndEot(simDay, minute);
  const solarMin = minute + eot;
  const ha = (solarMin / 4 - 180) * RAD;
  const lat = LATITUDE * RAD;
  const s = Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha);
  return Math.asin(Math.max(-1, Math.min(1, s))) / RAD;
}

/** Azimuth of the sun in degrees clockwise from north (for shadows later). */
export function sunAzimuth(simDay: number, minute: number): number {
  const { decl, eot } = declinationAndEot(simDay, minute);
  const ha = ((minute + eot) / 4 - 180) * RAD;
  const lat = LATITUDE * RAD;
  const az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(lat) - Math.tan(decl) * Math.cos(lat));
  return (az / RAD + 180 + 360) % 360;
}

/** Sunrise and sunset in minutes after midnight (upper limb, with refraction). */
export function sunTimes(simDay: number): { sunrise: number; sunset: number } {
  const cross = (from: number, to: number) => {
    let a = from, b = to;
    const up = sunElevation(simDay, a) < -0.833;
    for (let i = 0; i < 30; i++) {
      const m = (a + b) / 2;
      if ((sunElevation(simDay, m) < -0.833) === up) a = m;
      else b = m;
    }
    return (a + b) / 2;
  };
  return { sunrise: cross(0, 720), sunset: cross(720, 1440) };
}

// ---------------------------------------------------------------------------
// Light, in lux

export interface Weather {
  kind: "clear" | "cloudy" | "rain" | "fog";
  /** 0..100 */
  rain: number;
  /** 0..100 */
  fog: number;
  /** metres per second */
  wind: number;
  /** 0..100 */
  cloud: number;
}

/** How much of the open sky's light gets through cloud, rain and fog. */
export function weatherTransmission(w: Weather): number {
  let f = 1 - 0.8 * Math.pow(w.cloud / 100, 1.5);
  f *= Math.max(0.08, 1 - 0.009 * w.rain);
  f *= 1 - 0.5 * (w.fog / 100);
  return f;
}

/** Natural light on open ground for a sun elevation (degrees) and weather. */
export function skyLux(elevation: number, w: Weather): number {
  let clear: number;
  if (elevation >= 0) clear = 400 + 108000 * Math.pow(Math.sin(elevation * RAD), 1.15);
  else if (elevation >= -6) clear = 400 * Math.pow(10, 0.345 * elevation);
  else if (elevation >= -12) clear = 3.4 * Math.pow(10, (elevation + 6) * 0.59);
  else clear = 0.001;
  return Math.max(0.001, clear * weatherTransmission(w));
}

/** Street lamps by district (lux on the pavement), and neon spill where there is nightlife. */
export const LAMP_LUX: Record<District, number> = {
  downtown: 15, residential: 7, industrial: 3, waterfront: 3, entertainment: 12,
};
export const NEON_LUX: Record<District, number> = {
  downtown: 2, residential: 0, industrial: 0, waterfront: 0.5, entertainment: 12,
};

export function outdoorLux(o: { sky: number; lamps: boolean; district: District; weather: Weather }): number {
  const fogFactor = 1 - 0.5 * (o.weather.fog / 100);
  const artificial = o.lamps ? (LAMP_LUX[o.district] + NEON_LUX[o.district]) * fogFactor : 0;
  return o.sky + artificial;
}

/** Street lamps switch on when the natural light falls below this. */
export const LAMP_THRESHOLD_LUX = 300;

export function lampsOnAt(simDay: number, minute: number, w: Weather): boolean {
  return skyLux(sunElevation(simDay, minute), w) < LAMP_THRESHOLD_LUX;
}

/** Electric light in a room with its lamps on. */
export const ROOM_LAMP_LUX: Partial<Record<RoomType, number>> = {
  living: 100, parlor: 100, kitchen: 150, bedroom: 60, bathroom: 80, hall: 50, landing: 30, stairs: 30,
  lobby: 150, shopfloor: 500, backroom: 100, storeroom: 40, reception: 300, office: 400, frontdesk: 200,
  guestroom: 80, barroom: 60, cellar: 40, diningroom: 120, dancefloor: 50, workfloor: 300, loading: 100,
  lockers: 80, storage: 80, squadroom: 300, interview: 300, cells: 60, records: 300, switchboard: 400,
  equipment: 150, concourse: 150, ticketoffice: 300, platform: 30, baggage: 100, waiting: 120,
  bankhall: 400, vault: 200, newsroom: 400, pressroom: 300, archive: 200,
};

/** Daylight through windows plus lamps; a little street light leaks in at night. */
export function roomLux(o: { sky: number; windows: number; type: RoomType; lightOn: boolean; streetLamps: boolean }): number {
  const daylight = o.sky * Math.min(0.05, 0.012 * o.windows);
  const spill = o.streetLamps && o.windows > 0 ? 0.15 * o.windows : 0;
  const lamp = o.lightOn ? (ROOM_LAMP_LUX[o.type] ?? 100) : 0;
  return daylight + spill + lamp;
}

/** Below this much daylight a room in use has its lights on. */
export const ROOM_LIGHT_THRESHOLD = 300;
