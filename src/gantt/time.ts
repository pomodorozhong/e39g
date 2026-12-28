/**
 * Times on a Gantt board are wall-clock times such as "2026-12-18T19:00", with no time zone.
 * Inside e39g they are whole minutes since 1 January 1970, so the same board file gives the
 * same drawing on every computer, whatever its zone.
 */

export const HOUR = 60;
export const DAY = 24 * HOUR;

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-12-18T19:00" to minutes, or null when it isn't a real date and time. */
export function parseTime(value: string): number | null {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(value)) return null;
  const ms = Date.parse(`${value}:00Z`);
  // Date.parse may roll 31 February over into March, so check that it says the same time back.
  return Number.isNaN(ms) || formatTime(ms / 60_000) !== value ? null : ms / 60_000;
}

export const formatTime = (minute: number) => new Date(minute * 60_000).toISOString().slice(0, 16);

/** A time of day such as "19:00", or "24:00" for the end of the day, to minutes; null when it isn't one. */
export function parseClock(value: string): number | null {
  const m = /^(\d\d):(\d\d)$/.exec(value);
  if (!m) return null;
  const minutes = Number(m[1]) * HOUR + Number(m[2]);
  return Number(m[2]) < HOUR && minutes <= DAY ? minutes : null;
}

/** "45m", "2h" or "1h30m" to minutes, or null when it isn't one of those or is nothing. */
export function parseEstimate(value: string): number | null {
  const m = /^(?:(\d{1,4})h)?(?:(\d{1,4})m)?$/.exec(value);
  return (m && Number(m[1] ?? 0) * HOUR + Number(m[2] ?? 0)) || null;
}

export function formatEstimate(minutes: number): string {
  const h = Math.floor(minutes / HOUR);
  const m = minutes % HOUR;
  return `${h ? `${h}h` : ""}${m || !h ? `${m}m` : ""}`;
}

/** The day a time falls on, counted from 1 January 1970. */
export const dayOf = (minute: number) => Math.floor(minute / DAY);
const weekday = (day: number) => (((day + 4) % 7) + 7) % 7;
export const isWeekend = (day: number) => weekday(day) === 0 || weekday(day) === 6;

/** "19:45". */
export const clock = (minute: number) => formatTime(minute).slice(11);
/** "Fri 18 Dec". */
export function dayLabel(day: number): string {
  const date = new Date(day * DAY * 60_000);
  return `${DAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}
/** "Fri 18 Dec 19:45". */
export const when = (minute: number) => `${dayLabel(dayOf(minute))} ${clock(minute)}`;
