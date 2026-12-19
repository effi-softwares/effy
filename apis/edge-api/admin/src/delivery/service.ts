// 133: Settings › Delivery days and the settings half of Settings › Delivery fees. Every value is checked here and all
// errors are returned at once, so the form is fixed in one pass; nothing is saved until all of them pass.
import { checkRunTimes, melbourneDate, OPERATING_TZ, type ClosedDateDTO, type DeliverySettingsDTO, type DeliverySettingsInput } from "@effy/shared-types";
import { announce } from "@effy/edge-shared/live";

import * as repo from "./repository";
import { DeliveryError } from "./types";

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const AMOUNT = /^\d{1,7}(\.\d{1,2})?$/;
const MAX_ESTIMATE = 80;
const MAX_NOTE = 200;

/** After commit; never throws. Checkout re-reads its quote; the consoles re-read the settings; Dispatch its runs. */
const changed = (coverageMoved: boolean): Promise<void> =>
  announce([
    { scope: "ops", kind: "pricing" },
    { scope: "ops", kind: "dispatch" },
    ...(coverageMoved ? [{ scope: "ops" as const, kind: "coverage" as const }] : []),
  ]);

export async function getSettings(): Promise<DeliverySettingsDTO> {
  const s = await repo.readSettings(OPERATING_TZ);
  if (!s) throw new DeliveryError("settings_missing", "the delivery settings row is missing");
  return s;
}

interface FieldError {
  field: string;
  message: string;
}

const int = (v: unknown, field: string, min: number, max: number, label: string, errors: FieldError[]): number => {
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) {
    errors.push({ field, message: `${label} must be a whole number from ${min} to ${max}.` });
    return min;
  }
  return v;
};

const amount = (v: unknown, field: string, label: string, errors: FieldError[], positive = false): string => {
  if (typeof v !== "string" || !AMOUNT.test(v.trim()) || (positive && Number(v) <= 0)) {
    errors.push({ field, message: `${label} must be an amount like 36.00${positive ? ", more than 0" : ""}.` });
    return "0";
  }
  return v.trim();
};

const coordinate = (v: unknown, field: string, limit: number, label: string, errors: FieldError[]): string => {
  const n = typeof v === "string" ? Number(v.trim()) : typeof v === "number" ? v : Number.NaN;
  if (!Number.isFinite(n) || n < -limit || n > limit) {
    errors.push({ field, message: `${label} must be a number from -${limit} to ${limit}.` });
    return "0";
  }
  return n.toFixed(6);
};

/** Every field of the PUT, checked; all errors at once. */
export function parseSettings(body: unknown): DeliverySettingsInput {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const errors: FieldError[] = [];
  const cutoffTime = typeof b.cutoffTime === "string" && TIME.test(b.cutoffTime.trim()) ? b.cutoffTime.trim() : "";
  if (cutoffTime === "") errors.push({ field: "cutoffTime", message: "The cut-off is a time like 11:00." });
  const dailyOrderLimit = int(b.dailyOrderLimit, "dailyOrderLimit", 1, 100000, "The daily order limit", errors);
  const daysAhead = int(b.daysAhead, "daysAhead", 0, 30, "Days ahead", errors);
  const attemptsLimit = int(b.attemptsLimit, "attemptsLimit", 1, 10, "Delivery attempts", errors);
  const closedWeekdays = Array.isArray(b.closedWeekdays) ? [...new Set(b.closedWeekdays as unknown[])] : null;
  if (!closedWeekdays || closedWeekdays.some((d) => typeof d !== "number" || !Number.isInteger(d) || d < 1 || d > 7)) {
    errors.push({ field: "closedWeekdays", message: "Closed weekdays are 1 (Monday) to 7 (Sunday)." });
  } else if (closedWeekdays.length === 7) {
    errors.push({ field: "closedWeekdays", message: "Effy must deliver on at least one weekday." });
  }
  const courierEstimate = typeof b.courierEstimate === "string" ? b.courierEstimate.trim().replace(/\s+/g, " ") : "";
  if (courierEstimate === "" || courierEstimate.length > MAX_ESTIMATE) {
    errors.push({ field: "courierEstimate", message: `Write the courier estimate in 1 to ${MAX_ESTIMATE} characters, e.g. "usually 3-5 business days".` });
  }
  if (typeof b.courierOffered !== "boolean") errors.push({ field: "courierOffered", message: "Say whether courier delivery is on." });
  if (typeof b.vehicleCheckRequired !== "boolean") errors.push({ field: "vehicleCheckRequired", message: "Say whether the vehicle check is required." });
  const p = (typeof b.pricingPoint === "object" && b.pricingPoint !== null ? b.pricingPoint : {}) as Record<string, unknown>;
  const latitude = coordinate(p.latitude, "pricingPoint.latitude", 90, "Latitude", errors);
  const longitude = coordinate(p.longitude, "pricingPoint.longitude", 180, "Longitude", errors);
  const c = (typeof b.costModel === "object" && b.costModel !== null ? b.costModel : {}) as Record<string, unknown>;
  const driverPerHour = amount(c.driverPerHour, "costModel.driverPerHour", "Driver cost per hour", errors);
  const vanPerHour = amount(c.vanPerHour, "costModel.vanPerHour", "Van cost per hour", errors);
  const dropsPerHour = amount(c.dropsPerHour, "costModel.dropsPerHour", "Drops per hour", errors, true);
  if (errors.length > 0) throw new DeliveryError("invalid_settings", "check the delivery settings", { errors });
  // 135: the run times, each after the cut-off - also when it is the cut-off that moved.
  const runs = checkRunTimes(b.runTimes, cutoffTime);
  if (!runs.ok && runs.code === "run_time_before_cutoff") {
    throw new DeliveryError("run_time_before_cutoff", `the ${runs.time} run is not after the cut-off`, { time: runs.time });
  }
  if (!runs.ok) {
    throw new DeliveryError("run_times_invalid", "check the run times", { errors: [{ field: "runTimes", message: "Add 1 to 8 different run times, like 13:00." }] });
  }
  return {
    runTimes: runs.value,
    cutoffTime, dailyOrderLimit, daysAhead, attemptsLimit, closedWeekdays: (closedWeekdays as number[]).sort((x, y) => x - y),
    courierOffered: b.courierOffered as boolean, courierEstimate,
    pricingPoint: { latitude, longitude },
    costModel: { driverPerHour, vanPerHour, dropsPerHour },
    vehicleCheckRequired: b.vehicleCheckRequired as boolean,
  };
}

export async function putSettings(body: unknown, sub: string): Promise<DeliverySettingsDTO> {
  const distances = await repo.saveSettings(parseSettings(body), sub);
  await changed(distances !== undefined);
  const saved = await getSettings();
  return distances ? { ...saved, distances } : saved;
}

export async function addClosedDate(body: unknown, sub: string, now: Date = new Date()): Promise<ClosedDateDTO> {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const day = typeof b.day === "string" ? b.day.trim() : "";
  const note = typeof b.note === "string" && b.note.trim() !== "" ? b.note.trim().replace(/\s+/g, " ") : null;
  const errors: FieldError[] = [];
  if (!DAY.test(day) || Number.isNaN(new Date(`${day}T00:00:00Z`).getTime())) errors.push({ field: "day", message: "Choose a date." });
  if (note !== null && note.length > MAX_NOTE) errors.push({ field: "note", message: `Keep the note to ${MAX_NOTE} characters.` });
  if (errors.length > 0) throw new DeliveryError("invalid_settings", "check the closed date", { errors });
  if (day < melbourneDate(now)) throw new DeliveryError("closed_date_past", "a day that has passed cannot be closed");
  if (!(await repo.addClosedDate(day, note, sub))) throw new DeliveryError("closed_date_exists", "that day is already closed");
  await changed(false);
  const closed = (await getSettings()).closedDates.find((d) => d.day === day);
  return closed ?? { day, note, paidOrders: 0 };
}

export async function removeClosedDate(day: string, sub: string): Promise<void> {
  if (!DAY.test(day)) throw new DeliveryError("invalid_settings", "that is not a date", { errors: [{ field: "day", message: "Choose a date." }] });
  await repo.removeClosedDate(day, sub);
  await changed(false);
}
