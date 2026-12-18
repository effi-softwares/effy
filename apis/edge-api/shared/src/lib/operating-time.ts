// Wall-clock time in the operating zone: the one file that does zone arithmetic (the daily cut-off builds its instant
// here too, 133). On the day DST ends 02:30 happens twice; on the day it starts 02:30 does not exist.

import { OPERATING_TZ } from "@effy/shared-types";

export { OPERATING_TZ };

/** In minutes, from the runtime's zone database (full ICU on Lambda), never a hardcoded +10/+11. */
export function zoneOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: OPERATING_TZ,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(at);

  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  // The wall clock there, expressed as if it were UTC.
  const asUTC = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return Math.round((asUTC - at.getTime()) / 60_000);
}

function readsAs(at: Date, year: number, month: number, day: number, hour: number, minute: number): boolean {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: OPERATING_TZ,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return (
    get("year") === year &&
    get("month") === month &&
    get("day") === day &&
    get("hour") % 24 === hour % 24 &&
    get("minute") === minute
  );
}

/**
 * The instant a wall-clock time occurs on a local date. An ambiguous or skipped time resolves to the
 * earlier instant (a deadline may be strict, never loose): on dst's end the first 02:30, on its start
 * the instant just before the gap.
 */
export function instantAtLocalTime(year: number, month: number, day: number, hour: number, minute: number): Date {
  const naive = Date.UTC(year, month - 1, day, hour, minute, 0, 0);

  // The two offsets in force around this time; a day either side catches one transition, never two.
  const offsets = [
    zoneOffsetMinutes(new Date(naive - 24 * 3600_000)),
    zoneOffsetMinutes(new Date(naive + 24 * 3600_000)),
  ];

  const candidates = [...new Set(offsets)]
    .map((o) => naive - o * 60_000)
    .sort((a, b) => a - b);

  // Normally one candidate reads back as the requested time; two when ambiguous, none when skipped. Earliest wins.
  const valid = candidates.filter((c) => readsAs(new Date(c), year, month, day, hour, minute));
  return new Date((valid.length > 0 ? valid : candidates)[0]!);
}

export function localDateParts(at: Date): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: OPERATING_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return { year: get("year"), month: get("month"), day: get("day") };
}

/** 23:59:59 in the operating zone. Lives here because `midnight − 11 h` is wrong half the year. */
export function endOfLocalDay(at: Date): Date {
  const { year, month, day } = localDateParts(at);
  return new Date(instantAtLocalTime(year, month, day + 1, 0, 0).getTime() - 1000);
}

/** RFC 3339 in the operating zone (`2026-08-24T17:00:00+10:00`), so a shopper sees Effy's working day on any device. */
export function operatingStamp(at: Date): string {
  const offset = zoneOffsetMinutes(at);
  const local = new Date(at.getTime() + offset * 60_000).toISOString().slice(0, 19);
  const sign = offset < 0 ? "-" : "+";
  const abs = Math.abs(offset);
  return `${local}${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}
