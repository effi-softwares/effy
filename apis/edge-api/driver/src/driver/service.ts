// A valid driver-pool token is necessary but not sufficient: the record must exist and be active.

import { CUSTODY_BY_DRIVER, query } from "@effy/edge-shared";
import { tokenIsEnded } from "@effy/edge-shared/phones";
import { isOfferedAvatar, type DriverMeDTO, type DutyResponse, type RunMapPoint } from "@effy/shared-types";

import * as repo from "./repository";
import { DriverAccessError, type DriverRecord } from "./types";

const HUB_LABEL = "Effy Hub";

/**
 * Absent → not_provisioned; anything but `active` → not_active. Names the permitted state, so a new
 * status refuses by default. A token from before back-office ended it → signed_out (124).
 */
export async function requireDriver(sub: string, authTime: number | null): Promise<DriverRecord> {
  const record = await repo.findBySubject(sub);
  if (!record) throw new DriverAccessError("not_provisioned");
  if (record.status !== "active") throw new DriverAccessError("not_active");
  if (tokenIsEnded(authTime, record.signedOutBefore ?? null)) throw new DriverAccessError("signed_out");
  // 129: review access is off - the review driver is signed out at once, and cannot be used until it is on again.
  if (record.reviewClosed === true) throw new DriverAccessError("signed_out");
  return record;
}

/** The hub as a driver needs it (`hubPlace`): its point to navigate to and its street address to read. */
export interface HubForDriver {
  point: RunMapPoint | null;
  address: string | null;
}

export function toMeDTO(record: DriverRecord, hub: HubForDriver): DriverMeDTO {
  return {
    id: record.id,
    name: record.name,
    workEmail: record.workEmail,
    zone: record.coverageLabel,
    hub: HUB_LABEL,
    hubAddress: hub.address,
    hubPoint: hub.point,
    vehicle: { type: record.vehicleType, plate: record.vehiclePlate },
    dutyStatus: record.dutyStatus,
    vehicleCheck: { state: record.vehicleCheck ?? "none", vehicleLabel: record.vehicleLabel ?? null },
    avatar: record.avatar,
  };
}

/** The picture they are shown as (125). One that is not offered is refused; the caller has already checked the driver. */
export async function chooseAvatar(record: DriverRecord, avatar: unknown): Promise<DriverRecord | null> {
  if (!isOfferedAvatar(avatar)) return null;
  await repo.setAvatar(record.id, avatar);
  return { ...record, avatar };
}

/** Carries the items, not a count, so the driver can go and find them. */
export class HoldingPackagesError extends Error {
  constructor(readonly held: HeldPackage[]) {
    super("driver is still holding packages");
    this.name = "HoldingPackagesError";
  }
}

export interface HeldPackage {
  packageId: string;
  orderNumber: string;
  shopName: string;
}

export async function setDuty(
  record: DriverRecord,
  onDuty: boolean,
  expectedEndAt?: string | null,
  acknowledgeHeld = false,
): Promise<DutyResponse> {
  if (onDuty) {
    // Absent or malformed is null, meaning unknown; never an assumed shift length.
    const expected = normaliseExpectedEnd(expectedEndAt);
    await repo.goOnDuty(record.id, expected);
    const fresh = await repo.findBySubject(record.subject);
    return {
      dutyStatus: "on_duty",
      since: fresh?.onDutySince ?? null,
      expectedEndAt: fresh?.expectedEndAt ?? null,
    };
  }
  // A shift may not end silently with goods in the van: the driver must confirm. Picked-up work is
  // never reclaimed by a sweep, so unspoken it would sit in a parked van.
  if (!acknowledgeHeld) {
    const held = await query<{ package_id: string; order_number: string; shop_name: string }>(
      CUSTODY_BY_DRIVER,
      [record.id],
    );
    if (held.rows.length > 0) {
      throw new HoldingPackagesError(
        held.rows.map((r) => ({
          packageId: r.package_id,
          orderNumber: r.order_number,
          shopName: r.shop_name,
        })),
      );
    }
  }

  await repo.goOffDuty(record.id);
  return { dutyStatus: "off_duty", since: null, expectedEndAt: null };
}

/** ISO 8601 or null; never throws, so an optional field cannot block going on duty. */
function normaliseExpectedEnd(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}
