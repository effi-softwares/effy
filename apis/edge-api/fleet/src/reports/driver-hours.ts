// Pilot fix 27: duty time per driver per day, from duty sessions - what payroll needs. A session that runs past midnight
// is split at midnight on Effy's clock; an open session counts to now. Minutes, so nothing is rounded twice.

import { csvLine, OPERATING_TZ, query } from "@effy/edge-shared";
import { realDriverSql } from "@effy/edge-shared/review";
import type { DriverHoursReportDTO } from "@effy/shared-types";

import { validationError } from "../shared/errors";

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_HOURS_DAYS = 92;

const HOURS = `
  WITH days AS (SELECT generate_series($1::date, $2::date, interval '1 day')::date AS day),
       bounds AS (SELECT day, (day::timestamp AT TIME ZONE '${OPERATING_TZ}') AS s, ((day + 1)::timestamp AT TIME ZONE '${OPERATING_TZ}') AS e FROM days)
  SELECT d.id::text AS driver_id, d.name AS driver_name, b.day::text AS day,
         round(sum(extract(epoch FROM least(COALESCE(ds.ended_at, now()), b.e) - greatest(ds.started_at, b.s))) / 60)::int AS minutes,
         count(*)::int AS sessions
    FROM public.driver_duty_session ds
    JOIN public.driver d ON d.id = ds.driver_id
    JOIN bounds b ON ds.started_at < b.e AND COALESCE(ds.ended_at, now()) > b.s
   WHERE ${realDriverSql("d.id")}
   GROUP BY d.id, d.name, b.day
   ORDER BY d.name, d.id, b.day`;

export async function driverHours(from: string, to: string): Promise<DriverHoursReportDTO> {
  if (!DAY.test(from) || !DAY.test(to)) throw validationError("choose a period", [{ field: "from", message: "dates as yyyy-mm-dd" }]);
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
  if (days < 0 || days >= MAX_HOURS_DAYS) {
    throw validationError("choose a period of up to three months", [{ field: "to", message: `0–${MAX_HOURS_DAYS - 1} days after from` }]);
  }
  const rows = (await query<{ driver_id: string; driver_name: string; day: string; minutes: number; sessions: number }>(HOURS, [from, to])).rows;
  const byDriver = new Map<string, { driverId: string; driverName: string; minutes: number; days: number }>();
  for (const r of rows) {
    const t = byDriver.get(r.driver_id) ?? { driverId: r.driver_id, driverName: r.driver_name, minutes: 0, days: 0 };
    t.minutes += r.minutes;
    t.days += 1;
    byDriver.set(r.driver_id, t);
  }
  return {
    from,
    to,
    days: rows.map((r) => ({ driverId: r.driver_id, driverName: r.driver_name, day: r.day, minutes: r.minutes, sessions: r.sessions })),
    drivers: [...byDriver.values()],
  };
}

const hours = (minutes: number) => (minutes / 60).toFixed(2);

/** One row per driver per day, then each driver's total - hours to two places, minutes as recorded. */
export function driverHoursCsv(r: DriverHoursReportDTO): string {
  const lines = [csvLine(["Driver", "Day", "Hours", "Minutes", "Duty sessions"])];
  for (const d of r.days) lines.push(csvLine([d.driverName, d.day, hours(d.minutes), String(d.minutes), String(d.sessions)]));
  for (const t of r.drivers) lines.push(csvLine([t.driverName, `Total ${r.from} to ${r.to}`, hours(t.minutes), String(t.minutes), ""]));
  return lines.join("\r\n") + "\r\n";
}
