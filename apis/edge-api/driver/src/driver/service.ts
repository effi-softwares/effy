// A valid driver-pool token is necessary but not sufficient: the record must exist and be active.

import { endDuty, withTransaction } from "@effy/edge-shared";
import { tokenIsEnded } from "@effy/edge-shared/phones";
import { isOfferedAvatar, type DriverMeDTO, type DutyResponse } from "@effy/shared-types";

import * as repo from "./repository";
import { DriverAccessError, type DriverRecord } from "./types";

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

export function toMeDTO(record: DriverRecord): DriverMeDTO {
  return {
    id: record.id,
    name: record.name,
    workEmail: record.workEmail,
    vehicle: { type: record.vehicleType, plate: record.vehiclePlate },
    dutyStatus: record.dutyStatus,
    vehicleCheck: { state: record.vehicleCheck ?? "none", vehicleLabel: record.vehicleLabel ?? null },
    avatar: record.avatar,
    route: record.routeStatus ? { status: record.routeStatus } : null,
  };
}

/** The picture they are shown as (125). One that is not offered is refused; the caller has already checked the driver. */
export async function chooseAvatar(record: DriverRecord, avatar: unknown): Promise<DriverRecord | null> {
  if (!isOfferedAvatar(avatar)) return null;
  await repo.setAvatar(record.id, avatar);
  return { ...record, avatar };
}

/**
 * On duty, or off (135): off is refused while bags are on board (`RouteUnfinishedError`, 409 `route_unfinished`); a
 * route not yet started goes back to dispatch; the location is forgotten.
 */
export async function setDuty(record: DriverRecord, onDuty: boolean, expectedEndAt?: string | null): Promise<DutyResponse> {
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
  await withTransaction((tx) => endDuty(tx, { driverId: record.id }));
  return { dutyStatus: "off_duty", since: null, expectedEndAt: null };
}

/** ISO 8601 or null; never throws, so an optional field cannot block going on duty. */
function normaliseExpectedEnd(value: unknown): string | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  const t = Date.parse(value);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}
