import type { APIGatewayProxyStructuredResultV2 } from "aws-lambda";

import type { AuthedEvent, RequestScope } from "@effy/edge-shared";
import { forbidden, problem, ProblemType, subject, unavailable } from "@effy/edge-shared";
import type {
  ShopDetailDTO,
  ShopListItemDTO,
  ShopUserDTO,
} from "@effy/shared-types";

import { canManageShops, isActiveStaff } from "./authz";
import { isShopError } from "./types";
import type { ShopDetail, ShopListItem, ShopUser } from "./types";

const CONFLICT = "https://effyshopping.com/problems/conflict";
const named = (code: string) => `https://effyshopping.com/problems/${code}`;
const NOT_FOUND = "https://effyshopping.com/problems/not-found";

/** 401, 403 from the staff record, 503 on infra error. `read`: any staff; `mutate`: admin/manager. */
export async function guard(
  event: AuthedEvent,
  scope: RequestScope,
  level: "read" | "mutate",
): Promise<{ sub: string } | { deny: APIGatewayProxyStructuredResultV2 }> {
  const sub = subject(event);
  if (!sub) {
    return {
      deny: problem(401, ProblemType.Unauthenticated, "Authentication required",
        "a valid access token for this audience is required", scope),
    };
  }
  try {
    const ok = level === "read" ? await isActiveStaff(sub) : await canManageShops(sub);
    if (!ok) return { deny: forbidden(scope) };
  } catch (err) {
    scope.log.error(
      { err: err instanceof Error ? err.message : String(err), sub },
      "shop authz check failed",
    );
    return { deny: unavailable(scope) };
  }
  return { sub };
}

/** Unknown errors become 503 with the cause logged only. */
export function mapShopError(err: unknown, scope: RequestScope): APIGatewayProxyStructuredResultV2 {
  if (isShopError(err)) {
    switch (err.kind) {
      case "validation":
        if (err.code) return problem(422, named(err.code), "Cannot be done", err.message, scope, err.fields);
        return problem(400, ProblemType.ValidationFailed, "Validation failed", err.message, scope, err.fields);
      case "not_found":
        return problem(404, NOT_FOUND, "Not found", err.message, scope);
      case "conflict":
        if (err.code === "location_required_while_active") return problem(422, named(err.code), "Cannot be done", err.message, scope);
        return problem(409, err.code ? named(err.code) : CONFLICT, "Conflict", err.message, scope);
    }
  }
  scope.log.error({ err: err instanceof Error ? err.message : String(err) }, "shop op failed");
  return unavailable(scope);
}

export function toUserDTO(u: ShopUser): ShopUserDTO {
  return {
    id: u.id,
    subject: u.subject,
    email: u.email,
    name: u.name,
    roles: u.roles,
    status: u.status,
    lastSeenAt: u.lastSeenAt,
  };
}

export function toDetailDTO(d: ShopDetail): ShopDetailDTO {
  return {
    id: d.id,
    code: d.code,
    name: d.name,
    status: d.status,
    contactPhone: d.contactPhone,
    notes: d.notes,
    address: d.address,
    location: d.location,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    users: d.users.map(toUserDTO),
    ...(d.labelScanning ? { labelScanning: d.labelScanning } : {}),
    ...(d.packScanRequired !== undefined ? { packScanRequired: d.packScanRequired } : {}),
  };
}

export function toListItemDTO(i: ShopListItem): ShopListItemDTO {
  return { id: i.id, code: i.code, name: i.name, status: i.status, userCount: i.userCount, hasAddress: i.hasAddress, hasLocation: i.hasLocation, labelScanning: i.labelScanning };
}

