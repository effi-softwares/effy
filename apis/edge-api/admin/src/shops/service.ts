import { offsetListPage, SET_FULL_SENTENCE } from "@effy/edge-shared";
import type { ListPage } from "@effy/shared-types";

import * as cognito from "./cognito";
import { sendShopWelcome } from "./welcome";
import type { ShopListRequest } from "./list";
import * as repo from "./repository";
import {
  type ShopDetail,
  ShopError,
  type ShopLifecycleStatus,
  type ShopListItem,
  type ShopRole,
  type ShopStaffStatus,
  type ShopUser,
  SHOP_LIFECYCLE_STATUSES,
  SHOP_ROLES,
} from "./types";

function looksLikeEmail(v: unknown): v is string {
  return typeof v === "string" && /.+@.+/.test(v.trim());
}

function requireText(value: unknown, field: string, fields: { field: string; message: string }[]): void {
  if (typeof value !== "string" || value.trim().length === 0) {
    fields.push({ field, message: "must be a non-empty string" });
  }
}

function optionalText(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

/** Australia's bounds: a swapped pair falls outside them (134). */
const LAT_RANGE = [-44, -10] as const;
const LNG_RANGE = [112, 154] as const;
export const LOCATION_REQUIRED = "Add the warehouse's location before activating it";
export const LOCATION_REQUIRED_WHILE_ACTIVE = "An active warehouse needs its location - suspend it first to clear it";

function degrees(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : NaN;
  if (typeof v === "string" && v.trim() !== "") return /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : NaN;
  return null;
}

/**
 * The warehouse's point from a body (134): both or neither, decimal degrees, inside Australia, kept to six places.
 * Returns undefined when the body names neither key (leave alone), null to clear.
 */
export function locationPatch(patch: Record<string, unknown>): { latitude: string; longitude: string } | null | undefined {
  if (!("latitude" in patch) && !("longitude" in patch)) return undefined;
  const lat = degrees(patch.latitude);
  const lng = degrees(patch.longitude);
  if (lat === null && lng === null) return null;
  if (lat === null || lng === null || Number.isNaN(lat) || Number.isNaN(lng)) {
    throw new ShopError("validation", "give both latitude and longitude, in decimal degrees", [
      { field: "location", message: "give both latitude and longitude, in decimal degrees" },
    ]);
  }
  if (lat < LAT_RANGE[0] || lat > LAT_RANGE[1] || lng < LNG_RANGE[0] || lng > LNG_RANGE[1]) {
    throw new ShopError("validation", "That location is outside Australia - check latitude and longitude are not swapped", [
      { field: "location", message: "That location is outside Australia - check latitude and longitude are not swapped" },
    ], "location_out_of_range");
  }
  return { latitude: lat.toFixed(6), longitude: lng.toFixed(6) };
}

export async function listShops(req: ShopListRequest): Promise<ListPage<ShopListItem>> {
  const r = await repo.listShops(req);
  return offsetListPage(r.items, req, r);
}

export const shopViewCounts = (req: ShopListRequest) => repo.shopViewCounts(req.q);

export async function getShop(shopId: string): Promise<ShopDetail> {
  const detail = await repo.getShopDetail(shopId);
  if (!detail) throw new ShopError("not_found", "warehouse not found");
  return detail;
}

export async function createShop(
  input: {
    code?: unknown;
    name?: unknown;
    contactPhone?: unknown;
    notes?: unknown;
    latitude?: unknown;
    longitude?: unknown;
    primaryContact?: { name?: unknown; email?: unknown };
  },
  actorSub: string,
): Promise<ShopDetail> {
  const fields: { field: string; message: string }[] = [];
  requireText(input.code, "code", fields);
  requireText(input.name, "name", fields);
  requireText(input.primaryContact?.name, "primaryContact.name", fields);
  if (!looksLikeEmail(input.primaryContact?.email)) {
    fields.push({ field: "primaryContact.email", message: "must be a valid email" });
  }
  if (fields.length > 0) throw new ShopError("validation", "invalid warehouse", fields);

  const code = (input.code as string).trim();
  const name = (input.name as string).trim();
  const contactName = (input.primaryContact!.name as string).trim();
  const email = (input.primaryContact!.email as string).trim();

  if (await repo.shopExistsByCode(code)) {
    throw new ShopError("conflict", "a warehouse with this code already exists");
  }
  if (await repo.shopIdForEmail(email)) {
    throw new ShopError("conflict", "this email already belongs to a warehouse user");
  }

  // Cognito first: the returned sub is the DB key. Idempotent on retry.
  const sub = await cognito.ensureShopUser(email, contactName, "shop_manager");

  const location = locationPatch(input as Record<string, unknown>) ?? null;
  const shop = await repo.createShopWithManager(
    {
      code,
      name,
      contactPhone: optionalText(input.contactPhone),
      notes: optionalText(input.notes),
      location,
      primary: { sub, email, name: contactName },
    },
    actorSub,
  );
  await sendShopWelcome(email, { name: contactName, shopName: name, role: "shop_manager" });
  return shop;
}

const AU_STATES = ["ACT", "NSW", "NT", "QLD", "SA", "TAS", "VIC", "WA"];

/**
 * Returns only the keys the caller sent: null clears, absent leaves alone. The postcode is checked
 * strictly: a malformed one would match no coverage, silently.
 */
function addressPatch(patch: Record<string, unknown>): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  const fields: { field: string; message: string }[] = [];

  for (const key of ["addressLine1", "addressLine2", "suburb"]) {
    if (!(key in patch)) continue;
    out[key] = optionalText(patch[key]);
  }

  if ("postcode" in patch) {
    const v = optionalText(patch.postcode);
    if (v !== null && !/^[0-9]{4}$/.test(v)) {
      fields.push({ field: "postcode", message: "must be exactly four digits" });
    }
    out.postcode = v;
  }

  if ("state" in patch) {
    const v = optionalText(patch.state);
    if (v !== null && !AU_STATES.includes(v)) {
      fields.push({ field: "state", message: `must be one of ${AU_STATES.join(", ")}` });
    }
    out.state = v;
  }

  if (fields.length > 0) throw new ShopError("validation", "invalid warehouse address", fields);
  return out;
}

export async function editShop(
  shopId: string,
  patch: {
    name?: unknown;
    contactPhone?: unknown;
    notes?: unknown;
    addressLine1?: unknown;
    addressLine2?: unknown;
    suburb?: unknown;
    postcode?: unknown;
    state?: unknown;
    latitude?: unknown;
    longitude?: unknown;
  },
  actorSub: string,
): Promise<ShopDetail> {
  const current = await repo.getShopDetail(shopId);
  if (!current) throw new ShopError("not_found", "warehouse not found");

  let name = current.name;
  if ("name" in patch && patch.name !== undefined) {
    if (typeof patch.name !== "string" || patch.name.trim().length === 0) {
      throw new ShopError("validation", "invalid warehouse", [
        { field: "name", message: "must be a non-empty string" },
      ]);
    }
    name = patch.name.trim();
  }
  const contactPhone = "contactPhone" in patch ? optionalText(patch.contactPhone) : current.contactPhone;
  const notes = "notes" in patch ? optionalText(patch.notes) : current.notes;

  const location = locationPatch(patch as Record<string, unknown>);
  if (location === null && current.status === "active") throw new ShopError("conflict", LOCATION_REQUIRED_WHILE_ACTIVE, undefined, "location_required_while_active");
  return repo.updateShop(
    shopId,
    {
      name, contactPhone, notes, ...addressPatch(patch as Record<string, unknown>),
      ...(location === undefined ? {} : { latitude: location?.latitude ?? null, longitude: location?.longitude ?? null }),
    },
    actorSub,
  );
}

export async function changeShopStatus(
  shopId: string,
  to: unknown,
  actorSub: string,
): Promise<ShopDetail> {
  if (typeof to !== "string" || !(SHOP_LIFECYCLE_STATUSES as readonly string[]).includes(to)) {
    throw new ShopError("validation", "invalid status", [
      { field: "status", message: `must be one of ${SHOP_LIFECYCLE_STATUSES.join(", ")}` },
    ]);
  }
  const from = await repo.shopStatus(shopId);
  if (!from) throw new ShopError("not_found", "warehouse not found");
  if (from === to) throw new ShopError("conflict", `the warehouse is already ${to}`);
  if (to === "active" && !(await repo.shopHasLocation(shopId))) throw new ShopError("conflict", LOCATION_REQUIRED, undefined, "location_required");
  return repo.changeShopStatus(shopId, from, to as ShopLifecycleStatus, actorSub);
}

export async function removeShop(shopId: string, actorSub: string): Promise<void> {
  await repo.deleteShop(shopId, actorSub);
}

export async function addShopUser(
  shopId: string,
  input: { name?: unknown; email?: unknown; role?: unknown },
  actorSub: string,
): Promise<ShopUser> {
  const fields: { field: string; message: string }[] = [];
  requireText(input.name, "name", fields);
  if (!looksLikeEmail(input.email)) fields.push({ field: "email", message: "must be a valid email" });
  const role = input.role;
  if (typeof role !== "string" || !(SHOP_ROLES as readonly string[]).includes(role)) {
    fields.push({ field: "role", message: `must be one of ${SHOP_ROLES.join(", ")}` });
  }
  if (fields.length > 0) throw new ShopError("validation", "invalid warehouse user", fields);

  const name = (input.name as string).trim();
  const email = (input.email as string).trim();

  const boundShop = await repo.shopIdForEmail(email);
  if (boundShop) throw new ShopError("conflict", "this email already belongs to a warehouse user");
  // 103 FR-024: a shop's team is shown whole, so it is capped; refused before any sign-in is made.
  if (await repo.teamIsFull(shopId)) throw new ShopError("conflict", SET_FULL_SENTENCE);

  const sub = await cognito.ensureShopUser(email, name, role as ShopRole);
  const user = await repo.addShopUser(shopId, { sub, email, name, role: role as ShopRole }, actorSub);
  const shopName = await repo.shopNameOf(shopId);
  if (shopName) await sendShopWelcome(email, { name, shopName, role: role as ShopRole });
  return user;
}

export async function updateShopUser(
  shopId: string,
  userId: string,
  patch: { role?: unknown; status?: unknown },
  actorSub: string,
): Promise<ShopUser> {
  const target = await repo.getShopUserForUpdate(shopId, userId);

  const hasRole = "role" in patch && patch.role !== undefined;
  const hasStatus = "status" in patch && patch.status !== undefined;
  if (!hasRole && !hasStatus) {
    throw new ShopError("validation", "nothing to update", [
      { field: "body", message: "provide role and/or status" },
    ]);
  }

  let result: ShopUser | undefined;

  if (hasRole) {
    const role = patch.role;
    if (typeof role !== "string" || !(SHOP_ROLES as readonly string[]).includes(role)) {
      throw new ShopError("validation", "invalid role", [
        { field: "role", message: `must be one of ${SHOP_ROLES.join(", ")}` },
      ]);
    }
    if (!target.email) throw new ShopError("validation", "user has no email on record", []);
    // Cognito (the origin the shop service reconciles from) and the DB record.
    await cognito.setUserGroups(target.email, [role as ShopRole]);
    result = await repo.setShopUserRole(userId, role as ShopRole, actorSub);
  }

  if (hasStatus) {
    const status = patch.status;
    if (status !== "active" && status !== "disabled") {
      throw new ShopError("validation", "invalid status", [
        { field: "status", message: "must be active or disabled" },
      ]);
    }
    if (!target.email) throw new ShopError("validation", "user has no email on record", []);
    // Disabling a user also disables the identity account.
    if (status === "disabled") await cognito.disableUser(target.email);
    else await cognito.enableUser(target.email);
    result = await repo.setShopUserStatus(userId, status as ShopStaffStatus, actorSub);
  }

  return result!;
}
