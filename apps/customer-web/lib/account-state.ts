import { isDomainError } from "@effy/api-client"
import type { ClosurePreviewDTO, CustomerDTO } from "@effy/shared-types"

import { edgeApi, perCustomer } from "@/lib/api/edge"

/**
 * Why an account was refused (122, research R1). `/customer/v1/me` answers one uniform 403; the closure preview, which
 * answers closing and barred customers too, says which it was. Read only after a refusal.
 *
 * Server-only through `lib/api/edge`.
 *
 * The website used to keep "barred" from its owner; they can now act on it (contact us, delete), so it is said.
 */
export type RefusedState =
  /** Asked to be deleted; the window is running. */
  | { kind: "closing"; preview: ClosurePreviewDTO }
  /** The date they were told has passed. */
  | { kind: "gone"; preview: ClosurePreviewDTO }
  | { kind: "barred"; preview: ClosurePreviewDTO }
  /** Couldn't be found out: an outage, never reported as any of the above. */
  | { kind: "unknown" }

export type AccountState = { kind: "open"; customer: CustomerDTO } | RefusedState

type SessionTokens = { idToken: string; accessToken?: string | null }

/** What the preview says about an account `/me` has already refused. */
export async function refusedState(session: SessionTokens): Promise<RefusedState> {
  try {
    const preview = await edgeApi(session).get<ClosurePreviewDTO>("/customer/v1/closure", perCustomer)
    if (!preview.activeRequest) return { kind: "barred", preview }
    return { kind: preview.activeRequest.past ? "gone" : "closing", preview }
  } catch {
    return { kind: "unknown" }
  }
}

export async function accountState(session: SessionTokens): Promise<AccountState> {
  try {
    return { kind: "open", customer: await edgeApi(session).get<CustomerDTO>("/customer/v1/me", perCustomer) }
  } catch (err) {
    return isDomainError(err) && err.kind === "forbidden" ? refusedState(session) : { kind: "unknown" }
  }
}

/** Where a refused account goes. */
export function refusedPath(kind: RefusedState["kind"]): string {
  switch (kind) {
    case "closing":
    case "gone":
      return "/account/restore"
    case "barred":
      return "/account/restricted"
    case "unknown":
      return "/account/unavailable"
  }
}
