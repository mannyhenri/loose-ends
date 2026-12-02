/** One simulation tick is five minutes of city time. */
export const TICK_MINUTES = 5;
export const TICKS_PER_HOUR = 60 / TICK_MINUTES;
export const TICKS_PER_DAY = 24 * TICKS_PER_HOUR;

export type Tick = number;

export const dayOf = (t: Tick): number => Math.floor(t / TICKS_PER_DAY);
export const tickOfDay = (t: Tick): number => t - dayOf(t) * TICKS_PER_DAY;
export const at = (day: number, hour: number, minute = 0): Tick =>
  day * TICKS_PER_DAY + hour * TICKS_PER_HOUR + Math.floor(minute / TICK_MINUTES);

/** Round a duration in minutes up to whole ticks (never zero). */
export const minutesToTicks = (min: number): number => Math.max(1, Math.ceil(min / TICK_MINUTES));

export function formatTick(t: Tick): string {
  const d = dayOf(t);
  const m = tickOfDay(t) * TICK_MINUTES;
  const hh = String(Math.floor(m / 60)).padStart(2, "0");
  const mm = String(m % 60).padStart(2, "0");
  return `day ${d} ${hh}:${mm}`;
}
