/** Dates are plain "2026-12-30" text, so time zones can never shift a due date. */
export type Day = string;

const DAY_MS = 86_400_000;
const toMs = (day: Day) => Date.parse(`${day}T00:00:00Z`);
const toDay = (ms: number): Day => new Date(ms).toISOString().slice(0, 10);

export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const ms = toMs(text);
  return !Number.isNaN(ms) && toDay(ms) === text;
}

export const addDays = (day: Day, days: number): Day => toDay(toMs(day) + days * DAY_MS);

export const daysBetween = (from: Day, to: Day): number => Math.round((toMs(to) - toMs(from)) / DAY_MS);

/** Counts from the first date each time, so 31 Jan gives 28 Feb and then 31 Mar. */
export function addMonths(first: Day, months: number): Day {
  const [year, month, day] = first.split("-").map(Number) as [number, number, number];
  const lastOfMonth = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return toDay(Date.UTC(year, month - 1 + months, Math.min(day, lastOfMonth)));
}

/** Today's date in India, wherever the server is. */
export const todayInIndia = (now = new Date()): Day =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);

export const showDay = (day: Day): string =>
  new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(toMs(day));
