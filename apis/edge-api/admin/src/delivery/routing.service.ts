// 135: Settings › Routing. Every value checked (the ranges are shared-types' `ROUTING_RANGES`, the database's checks);
// all errors at once; the next run plans with what is saved. Dispatch re-reads (ops `dispatch`).
import { announce } from "@effy/edge-shared/live";
import { validateRoutingSettings, type RoutingSettingsDTO } from "@effy/shared-types";

import * as repo from "./routing.repository";
import { DeliveryError } from "./types";

export async function getRouting(): Promise<RoutingSettingsDTO> {
  const r = await repo.readRouting();
  if (!r) throw new DeliveryError("settings_missing", "the delivery settings row is missing");
  return r;
}

const num = (v: unknown): number => (typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : Number.NaN);

/** The PUT body as settings; anything that is not a number becomes NaN and is refused by the range check. */
export function parseRouting(body: unknown): RoutingSettingsDTO {
  const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
  const q = b.quarters as Record<string, unknown> | null | undefined;
  const address = typeof q?.address === "string" ? q.address.trim().replace(/\s+/g, " ") : null;
  return {
    quarters: q === null || q === undefined ? null : { address: address === "" ? "" : address, lat: num(q.lat), lng: num(q.lng) },
    maxStopsPerRoute: num(b.maxStopsPerRoute),
    averageSpeedKmh: num(b.averageSpeedKmh),
    minutesPerPickup: num(b.minutesPerPickup),
    minutesPerDrop: num(b.minutesPerDrop),
    roadFactor: num(b.roadFactor),
    balanceWeight: num(b.balanceWeight),
    exceptionsAlertThreshold: num(b.exceptionsAlertThreshold),
    locationFreshMinutes: num(b.locationFreshMinutes),
  };
}

export async function putRouting(body: unknown, sub: string): Promise<RoutingSettingsDTO> {
  const input = parseRouting(body);
  const errors = validateRoutingSettings(input);
  if (errors.length > 0) throw new DeliveryError("invalid_routing", "check the routing settings", { errors });
  await repo.saveRouting(input, sub);
  await announce([{ scope: "ops", kind: "dispatch" }]);
  return getRouting();
}
