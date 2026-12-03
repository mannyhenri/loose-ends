import { dayOf, TICK_MINUTES, type Tick } from "./time";

/** Day 0 of every world is Monday 3 March 1947 (see docs/DESIGN.md). */
export const START_DATE = { year: 1947, month: 3, day: 3 } as const;

export const WEEKDAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"] as const;
export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

/** 0 = Monday ... 6 = Sunday. */
export const dayOfWeek = (day: number): number => ((day % 7) + 7) % 7;
export const isWeekend = (day: number): boolean => dayOfWeek(day) >= 5;
/** Bit for a day in a weekly mask (bit 0 = Monday). */
export const dayBit = (day: number): number => 1 << dayOfWeek(day);

/** Minute of the week since the world began (tick * 5). */
export const minuteOf = (t: Tick): number => t * TICK_MINUTES;
export const minuteOfDay = (t: Tick): number => (t * TICK_MINUTES) % 1440;

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export interface CalendarDate { year: number; month: number; day: number }

export function dateOf(simDay: number): CalendarDate {
  let { year, month, day } = START_DATE as CalendarDate;
  day += simDay;
  for (;;) {
    const leap = month === 2 && (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 1 : 0;
    const len = MONTH_DAYS[month - 1]! + leap;
    if (day <= len) break;
    day -= len;
    month++;
    if (month > 12) (month = 1, year++);
  }
  return { year, month, day };
}

/** Day of the year, 1-based, for sun calculations. */
export function dayOfYear(simDay: number): number {
  const d = dateOf(simDay);
  let n = d.day;
  for (let m = 1; m < d.month; m++) n += MONTH_DAYS[m - 1]!;
  return n;
}

export function formatDate(t: Tick): string {
  const day = dayOf(t);
  const d = dateOf(day);
  const m = minuteOfDay(t);
  const h = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, "0");
  const h12 = ((h + 11) % 12) + 1;
  return `${WEEKDAY_NAMES[dayOfWeek(day)]} ${d.day} ${MONTH_NAMES[d.month - 1]} ${d.year}, ${h12}:${mm} ${h < 12 ? "AM" : "PM"}`;
}

/** Weekly wages are paid on Fridays; salaries on the last weekday of the month. */
export function isPayday(simDay: number, kind: "weekly" | "monthly"): boolean {
  if (kind === "weekly") return dayOfWeek(simDay) === 4;
  if (dayOfWeek(simDay) >= 5) return false;
  // last weekday: no weekday remains in this month after today
  const month = dateOf(simDay).month;
  for (let d = simDay + 1; dateOf(d).month === month; d++) if (dayOfWeek(d) < 5) return false;
  return true;
}

/** The street market runs on Wednesdays and Saturdays. */
export const isMarketDay = (simDay: number): boolean => dayOfWeek(simDay) === 2 || dayOfWeek(simDay) === 5;
