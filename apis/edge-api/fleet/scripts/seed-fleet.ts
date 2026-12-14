// `make seed-fleet` (dev only): the vans in db/seeds/fleet_dev.json, and any ordinary dev drivers it lists, through the
// fleet service's own writers - `createVehicle` (the plate check and audit), `createDriverUser` + `insertDriver` (the
// driver-pool login first, confirmed, no invite; its sub is the record's key) and `issueVehicle`. No welcome email: a
// dev driver signs in with an emailed code, which needs nothing from it. Review drivers and a review set's vans are never
// made here (`make review-ready`).
//
// Safe to run again: a plate or a work email that exists is left as it is.
//
// Run by scripts/seed-fleet.sh (which supplies the database and the pool from SSM), never by hand.
import { readFileSync } from "node:fs";

import { logger, pooled, type RequestScope } from "@effy/edge-shared";
import type { VehicleCreateRequest } from "@effy/shared-types";

import { createDriverUser, DriverUserExistsError, lookupDriverUser } from "../src/drivers/cognito";
import * as driverRepo from "../src/drivers/repository";
import { issueVehicle } from "../src/holdings/service";
import { recordAudit } from "../src/shared/audit";
import { createVehicle } from "../src/vehicles/service";

type VehicleSeed = Omit<VehicleCreateRequest, "registrationExpiresOn" | "insuranceExpiresOn" | "roadworthyExpiresOn"> & {
  registrationExpiresInDays?: number;
  insuranceExpiresInDays?: number;
  roadworthyExpiresInDays?: number;
};
interface DriverSeed {
  name: string;
  email: string;
  contactPhone?: string | null;
  licenceClass?: "C" | "LR" | "MR" | "HR" | null;
  licenceExpiresInDays?: number;
  van?: string;
}

export const scope = { log: logger.child({ tool: "seed-fleet" }), requestId: "seed-fleet", instance: "seed-fleet" } as unknown as RequestScope;

function fail(message: string): never {
  console.error(`seed-fleet: ${message}`);
  process.exit(1);
}

function inDays(days: number | undefined): string | null {
  if (days === undefined) return null;
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

/** Recorded as the creator: the first active back-office person (the break-glass admin). */
export async function actorSub(): Promise<string> {
  const r = await pooled.query<{ sub: string }>(
    `SELECT cognito_sub AS sub FROM admin.staff WHERE status = 'active' AND removed_at IS NULL ORDER BY created_at LIMIT 1`,
  );
  if (!r.rows[0]) fail("no active back-office person to record as the creator");
  return r.rows[0].sub;
}

/** The driver at `email`, created (login, then record, then audit) when there is none. Returns its id. */
export async function ensureDriver(
  d: { name: string; email: string; profile?: Record<string, unknown> },
  actor: string,
): Promise<{ id: string; created: boolean }> {
  const email = d.email.trim().toLowerCase();
  const existing = await driverRepo.findByWorkEmail(email);
  if (existing) return { id: existing.id, created: false };
  let sub: string;
  try {
    sub = await createDriverUser(email, d.name);
  } catch (err) {
    if (!(err instanceof DriverUserExistsError)) throw err;
    // A login with no record (a run stopped half-way): this tool adopts it, back-office never does.
    const found = await lookupDriverUser(email);
    if (!found) throw err;
    sub = found.sub;
  }
  const id = await driverRepo.insertDriver({ sub, name: d.name, workEmail: email, profile: d.profile ?? {} });
  await recordAudit({ actorSub: actor, action: "driver.created", driverId: id, detail: { by: "seed" } });
  return { id, created: true };
}

/**
 * Issues `plate` (or, without one, the first free active REAL van - never a review set's) to the driver unless they already
 * hold a vehicle. `issueVehicle` refuses a review set's van to anyone but that set's drivers.
 */
export async function ensureVan(driverId: string, actor: string, plate?: string): Promise<string | null> {
  const held = await pooled.query<{ plate: string }>(
    `SELECT v.registration_plate AS plate FROM public.vehicle_holding h JOIN public.vehicle v ON v.id = h.vehicle_id
      WHERE h.driver_id = $1 AND h.ended_at IS NULL`,
    [driverId],
  );
  if (held.rows[0]) return held.rows[0].plate;
  const free = await pooled.query<{ id: string; plate: string }>(
    `SELECT v.id::text AS id, v.registration_plate AS plate FROM public.vehicle v
      WHERE v.status = 'active' AND ($1::text IS NULL OR v.registration_plate = $1) AND ($1::text IS NOT NULL OR v.review_set IS NULL)
        AND NOT EXISTS (SELECT 1 FROM public.vehicle_holding h WHERE h.vehicle_id = v.id AND h.ended_at IS NULL)
      ORDER BY v.registration_plate LIMIT 1`,
    [plate ?? null],
  );
  const v = free.rows[0];
  if (!v) return null;
  await issueVehicle(v.id, { driverId, odometerStartKm: null, note: "Issued by a seed" }, actor, scope);
  return v.plate;
}

async function main(): Promise<void> {
  const [file] = process.argv.slice(2);
  if (!file) fail("usage: seed-fleet.ts <fleet.json>");
  const seed = JSON.parse(readFileSync(file, "utf8")) as { vehicles?: VehicleSeed[]; drivers?: DriverSeed[] };
  const actor = await actorSub();

  for (const v of seed.vehicles ?? []) {
    const exists = await pooled.query(`SELECT 1 FROM public.vehicle WHERE registration_plate = $1`, [v.registrationPlate]);
    if ((exists.rowCount ?? 0) > 0) {
      console.log(`  ${v.registrationPlate.padEnd(9)} already there`);
      continue;
    }
    const { registrationExpiresInDays, insuranceExpiresInDays, roadworthyExpiresInDays, ...rest } = v;
    await createVehicle(
      {
        ...rest,
        registrationExpiresOn: inDays(registrationExpiresInDays),
        insuranceExpiresOn: inDays(insuranceExpiresInDays),
        roadworthyExpiresOn: inDays(roadworthyExpiresInDays),
        insurancePolicyReference: `FICTIONAL-${v.registrationPlate}`,
      },
      actor,
      scope,
    );
    console.log(`  ${v.registrationPlate.padEnd(9)} ${v.make} ${v.model} - added`);
  }

  for (const d of seed.drivers ?? []) {
    const profile: Record<string, unknown> = {};
    if (d.contactPhone) profile.contactPhone = d.contactPhone;
    if (d.licenceClass) profile.licenceClass = d.licenceClass;
    if (d.licenceExpiresInDays !== undefined) profile.licenceExpiresOn = inDays(d.licenceExpiresInDays);
    const { id, created } = await ensureDriver({ name: d.name, email: d.email, profile }, actor);
    const van = await ensureVan(id, actor, d.van);
    console.log(`  ${d.name} <${d.email.toLowerCase()}> - ${created ? "added" : "already there"}${van ? `, holds ${van}` : ", no free van"}`);
  }
  process.exit(0);
}

// Imported by review-ready.ts for its helpers; runs only as the entry point.
if (process.argv[1]?.endsWith("seed-fleet.ts")) {
  main().catch((err) => fail(`failed - ${err instanceof Error ? err.message : String(err)}`));
}
