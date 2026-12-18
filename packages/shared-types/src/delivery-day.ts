/**
 * 133: the delivery day in words - the ONLY place these words are written. Customer-web, emails and the server import
 * this file; the customer app's `DeliveryDayWords.kt` is its twin, pinned to `delivery-day.fixtures.json`.
 *
 * Every date is on Effy's clock (`OPERATING_TZ`), never the device's. `Intl` reads the wall clock only and never produces
 * text: ICU output differs between runtimes.
 */

import { OPERATING_TZ } from "./operating-zone";

export const DELIVERY_DAY_WORDS = {
  today: "Arrives today",
  tomorrow: "Arrives tomorrow",
  /** `{day}` = "Fri 19 Dec". */
  on: "Arrives {day}",
  /** `{time}` = "1 h 20 m" | "20 m". */
  countdown: "Order within {time} for today",
  chooseAnother: "Choose another day",
  /** `{estimate}` = the business's words, e.g. "usually 3-5 business days". Always said as an estimate. */
  courier: "Courier delivery - {estimate}",
  acceptCourier: "Accept courier delivery",
  dayChanged: "Your delivery day has changed. Please check it before paying.",
  dayFull: "That day is now full. Please choose another day.",
  noDeliveryDay: "Sorry, there's no delivery day available right now.",
  /** Notification title when staff change an order's day. */
  changedTitle: "Your delivery day changed",
  changedBody: "Tap to see the new day.",
} as const;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

interface WallClock {
  isoDate: string;
  hour: number;
  minute: number;
}

/** What Effy's wall clock reads at an instant. */
function wallClock(at: Date): WallClock {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: OPERATING_TZ,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return { isoDate: `${get("year")}-${get("month")}-${get("day")}`, hour: Number(get("hour")) % 24, minute: Number(get("minute")) };
}

/** The date (yyyy-mm-dd) on Effy's clock at an instant. (The name is history: it means "on Effy's clock".) */
export function melbourneDate(at: Date): string {
  return wallClock(at).isoDate;
}

/** A calendar date plus `days` (arithmetic on the ISO string: a date has no time zone). */
export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "Fri 19 Dec" - no year (a delivery day is at most a few weeks away). */
export function formatDeliveryDay(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

/** "Arrives today" / "Arrives tomorrow" / "Arrives Fri 19 Dec", relative to `now` on Effy's clock. */
export function arrivesLine(isoDate: string, now: Date): string {
  const today = melbourneDate(now);
  if (isoDate === today) return DELIVERY_DAY_WORDS.today;
  if (isoDate === addDays(today, 1)) return DELIVERY_DAY_WORDS.tomorrow;
  return DELIVERY_DAY_WORDS.on.replace("{day}", formatDeliveryDay(isoDate));
}

/**
 * "Order within 1 h 20 m for today" until the cut-off; null at or after it. Whole minutes left, rounded down: under a
 * minute is null too, so the line never says "0 m". "2 h" on the hour, "45 m" under an hour.
 */
export function countdownLine(cutoffAt: string | Date, now: Date): string | null {
  const left = Math.floor(((cutoffAt instanceof Date ? cutoffAt : new Date(cutoffAt)).getTime() - now.getTime()) / 60_000);
  if (!(left > 0)) return null;
  const h = Math.floor(left / 60);
  const m = left % 60;
  const time = h === 0 ? `${m} m` : m === 0 ? `${h} h` : `${h} h ${m} m`;
  return DELIVERY_DAY_WORDS.countdown.replace("{time}", time);
}

/** "Courier delivery - usually 3-5 business days": always the estimate, never a day. */
export function courierSentence(estimate: string): string {
  return DELIVERY_DAY_WORDS.courier.replace("{estimate}", estimate.trim());
}

/** "5 pm", "5:30 pm", "12 pm" (noon), "12 am" (midnight). */
function clock(hour: number, minute: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const suffix = hour < 12 ? "am" : "pm";
  return minute === 0 ? `${h12} ${suffix}` : `${h12}:${String(minute).padStart(2, "0")} ${suffix}`;
}

/**
 * A moment in words on Effy's clock, relative to today: "1:15 pm" today, "tomorrow 11:15 am", otherwise
 * "Thu 9 Oct 11:15 am". Written by the server for clients that never format a time.
 */
export function formatMoment(at: Date | string, now: Date): string {
  const m = wallClock(at instanceof Date ? at : new Date(at));
  const time = clock(m.hour, m.minute);
  const today = melbourneDate(now);
  if (m.isoDate === today) return time;
  if (m.isoDate === addDays(today, 1)) return `tomorrow ${time}`;
  return `${formatDeliveryDay(m.isoDate)} ${time}`;
}
