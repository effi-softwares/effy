import { OPERATING_CITY } from "@effy/shared-types";
import { announce } from "@effy/edge-shared/live";

import * as repo from "./repository";
import { DeliveryError, type Settings } from "./types";

export async function getSettings(): Promise<Settings | null> {
  return repo.readSettings();
}

export async function putSettings(input: Settings, sub: string): Promise<Settings> {
  if (Number.isNaN(Number(input.hubLatitude)) || Number.isNaN(Number(input.hubLongitude))) {
    throw new DeliveryError("invalid_zone", "hub latitude and longitude must be numbers");
  }
  if (!Number.isInteger(input.samedayPrepBufferMin) || input.samedayPrepBufferMin < 0) {
    throw new DeliveryError("invalid_zone", "prep buffer must be a non-negative whole number of minutes");
  }
  const hubAddress = hubAddressOf(input.hubAddress);
  const saved = await repo.upsertSettings({ ...input, hubAddress }, sub);
  // A hub move changed distances: an open Coverage screen re-reads.
  if (saved.distances) await announce([{ scope: "ops", kind: "coverage" }]);
  return saved;
}

/** The longest hub address kept (`delivery_settings_hub_address_ck`). */
export const HUB_ADDRESS_MAX = 200;

/** Trimmed; blank is "not set" (null). Not sent at all is also null: there is no other writer to keep a value for. */
function hubAddressOf(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") throw new DeliveryError("invalid_zone", "hub address must be text", { field: "hubAddress" });
  const text = raw.trim().replace(/\s+/g, " ");
  if (text === "") return null;
  if (text.length > HUB_ADDRESS_MAX) {
    throw new DeliveryError("invalid_zone", `Keep the hub address to ${HUB_ADDRESS_MAX} characters.`, { field: "hubAddress" });
  }
  return text;
}

export async function listCollectionRuns() {
  return repo.listCollectionRuns();
}

export async function createCollectionRun(runTime: string, label: string | null, sub: string) {
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test((runTime ?? "").trim())) {
    throw new DeliveryError("invalid_zone", `run time must be HH:MM (24-hour, ${OPERATING_CITY} time)`);
  }
  await repo.createCollectionRun(runTime.trim(), label?.trim() || null, sub);
  return repo.listCollectionRuns();
}

export async function deleteCollectionRun(id: string, sub: string) {
  await repo.deleteCollectionRun(id, sub);
  return repo.listCollectionRuns();
}
