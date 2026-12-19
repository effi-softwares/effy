/**
 * Settings › Routing (135): drivers' quarters and every value the route engine uses. `GET/PUT /admin/v1/delivery/routing`.
 * The ranges are the database's checks (migration 20261220090000), written once here for the form and the service.
 */

export interface QuartersDTO {
  /** What staff call it, for display only (≤ 200). */
  address: string | null;
  lat: number;
  lng: number;
}

export interface RoutingSettingsDTO {
  /** Where every driver's first route of the day starts. A run refuses to plan while unset. */
  quarters: QuartersDTO | null;
  maxStopsPerRoute: number;
  averageSpeedKmh: number;
  minutesPerPickup: number;
  minutesPerDrop: number;
  roadFactor: number;
  balanceWeight: number;
  exceptionsAlertThreshold: number;
  locationFreshMinutes: number;
}

export type RoutingNumberField = Exclude<keyof RoutingSettingsDTO, "quarters">;

/** Each value's range, step and words (the form's labels and help). */
export const ROUTING_RANGES: Record<RoutingNumberField, { min: number; max: number; step: number; label: string; help: string }> = {
  maxStopsPerRoute: { min: 1, max: 100, step: 1, label: "Most drops on a route", help: "A route never has more drops than this." },
  averageSpeedKmh: { min: 5, max: 120, step: 0.5, label: "Average speed (km/h)", help: "Used to estimate how long a route takes." },
  minutesPerPickup: { min: 0, max: 60, step: 0.5, label: "Minutes at each warehouse", help: "Time a driver spends picking up at one warehouse." },
  minutesPerDrop: { min: 0, max: 60, step: 0.5, label: "Minutes at each drop", help: "Time a driver spends handing over one order." },
  roadFactor: { min: 1, max: 3, step: 0.01, label: "Road factor", help: "Roads are longer than a straight line by this much." },
  balanceWeight: { min: 0, max: 10, step: 0.01, label: "Balance", help: "Higher evens out route times; lower keeps routes short." },
  exceptionsAlertThreshold: { min: 0, max: 1000, step: 1, label: "Alert after this many exceptions", help: "The operator is alerted when more orders than this miss their day." },
  locationFreshMinutes: { min: 1, max: 120, step: 1, label: "Driver location stays fresh for (minutes)", help: "A later route starts from the driver's location only if it is this recent." },
};

/** Australia, as the database checks it. */
export const QUARTERS_BOUNDS = { latMin: -44, latMax: -10, lngMin: 112, lngMax: 154 } as const;
export const QUARTERS_ADDRESS_MAX = 200;

export interface RoutingFieldError {
  field: RoutingNumberField | "quarters" | "quarters.address";
  message: string;
}

/** Every problem with a routing settings body; empty when it may be saved. */
export function validateRoutingSettings(input: RoutingSettingsDTO): RoutingFieldError[] {
  const errors: RoutingFieldError[] = [];
  for (const field of Object.keys(ROUTING_RANGES) as RoutingNumberField[]) {
    const v = input[field];
    const r = ROUTING_RANGES[field];
    if (typeof v !== "number" || !Number.isFinite(v) || v < r.min || v > r.max) {
      errors.push({ field, message: `Between ${r.min} and ${r.max}` });
    } else if ((field === "maxStopsPerRoute" || field === "exceptionsAlertThreshold" || field === "locationFreshMinutes") && !Number.isInteger(v)) {
      errors.push({ field, message: "A whole number" });
    }
  }
  const q = input.quarters;
  if (q !== null) {
    const b = QUARTERS_BOUNDS;
    if (typeof q.lat !== "number" || typeof q.lng !== "number" || !(q.lat >= b.latMin && q.lat <= b.latMax && q.lng >= b.lngMin && q.lng <= b.lngMax)) {
      errors.push({ field: "quarters", message: "A place in Australia" });
    }
    if (q.address !== null && (q.address.trim() === "" || q.address.length > QUARTERS_ADDRESS_MAX)) {
      errors.push({ field: "quarters.address", message: `1 to ${QUARTERS_ADDRESS_MAX} characters` });
    }
  }
  return errors;
}

/** "HH:MM", 00:00-23:59. */
export const RUN_TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
export const MAX_RUN_TIMES = 8;

/**
 * The run-time rules (135, research R4): 1-8 distinct "HH:MM" times, each after the cut-off. Returns them sorted, or
 * the refusal: `run_times_invalid` (empty, too many, malformed, repeated) or `run_time_before_cutoff` (naming the time).
 */
export function checkRunTimes(
  runTimes: unknown,
  cutoffTime: string,
): { ok: true; value: string[] } | { ok: false; code: "run_times_invalid" | "run_time_before_cutoff"; time?: string } {
  if (!Array.isArray(runTimes) || runTimes.length < 1 || runTimes.length > MAX_RUN_TIMES) return { ok: false, code: "run_times_invalid" };
  if (!runTimes.every((t) => typeof t === "string" && RUN_TIME_RE.test(t))) return { ok: false, code: "run_times_invalid" };
  const sorted = [...(runTimes as string[])].sort();
  if (new Set(sorted).size !== sorted.length) return { ok: false, code: "run_times_invalid" };
  const early = sorted.find((t) => t <= cutoffTime.slice(0, 5));
  if (early !== undefined) return { ok: false, code: "run_time_before_cutoff", time: early };
  return { ok: true, value: sorted };
}
