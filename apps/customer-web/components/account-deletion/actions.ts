"use server"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { isDomainError } from "@effy/api-client"
import {
  CLOSURE_REFUSAL_WORDS,
  deletionDate,
  type ClosureChallengeResultDTO,
  type ClosureResultDTO,
} from "@effy/shared-types"

import { edgeApi, perCustomer } from "@/lib/api/edge"
import { getSession } from "@/lib/dal"
import { CLOSED_COOKIE, closedCookieOptions } from "@/lib/session-cookies"
import { endSession } from "@/lib/sign-out"

/**
 * Deleting an account, and restoring one. Server Actions are public endpoints: each re-reads the session, and the backend
 * decides (a barred customer may delete; a closing one may only restore). Nothing offers anything but deleting.
 */

/** `stale`: what is on the screen is out of date (an order is on its way, or it is already closing) - read it again. */
export type Refusal = { ok: false; error: string; stale?: boolean }
type Result<T = unknown> = ({ ok: true } & T) | Refusal

const SIGN_IN_AGAIN: Refusal = { ok: false, error: "Please sign in again." }
const refusedWith = (err: unknown, slug: string) => isDomainError(err) && err.type?.endsWith(`/${slug}`) === true
const field = (err: unknown, name: string) => (isDomainError(err) ? (err.fields?.find((f) => f.field === name)?.message ?? "") : "")

function refusal(err: unknown, fallback: string): Refusal {
  if (refusedWith(err, "closure-blocked") || refusedWith(err, "closure-requested")) {
    return { ok: false, error: "Something changed. Check the page and try again.", stale: true }
  }
  if (refusedWith(err, "payment-in-progress")) {
    return { ok: false, error: CLOSURE_REFUSAL_WORDS["payment-in-progress"](field(err, "orderNumber")) }
  }
  const status = isDomainError(err) ? err.status : undefined
  if (status === 429) return { ok: false, error: "Too many attempts. Wait a few minutes and try again." }
  if (status === 400) return { ok: false, error: "That code isn't right or has expired. Check it, or send another one." }
  return { ok: false, error: fallback }
}

/** Emails the code, keyed on the verified email (so it works for a Google-only customer). */
export async function requestClosureCode(): Promise<Result<{ maskedDestination: string }>> {
  const session = await getSession()
  if (!session) return SIGN_IN_AGAIN
  try {
    const res = await edgeApi(session).post<ClosureChallengeResultDTO>("/customer/v1/closure/challenge", {}, perCustomer)
    return { ok: true, maskedDestination: res.maskedDestination }
  } catch (err) {
    return refusal(err, "We couldn't send that code. Please try again.")
  }
}

/** Verifies the code and closes the account, then this browser's session with it. Redirects on success. */
export async function closeAccount(code: string): Promise<Result> {
  const session = await getSession()
  if (!session) return SIGN_IN_AGAIN

  let closed: ClosureResultDTO
  try {
    closed = await edgeApi(session).post<ClosureResultDTO>("/customer/v1/closure", { code }, perCustomer)
  } catch (err) {
    return refusal(err, "We couldn't delete your account. Please try again.")
  }

  // ⚠ The account is closed from here: nothing below may be reported as a failure.
  await endSession({ allDevices: false })
  ;(await cookies()).set(
    CLOSED_COOKIE,
    JSON.stringify({ closedOn: closed.closedOn, eraseOn: closed.eraseOn, email: closed.maskedDestination }),
    closedCookieOptions(),
  )
  redirect("/account-closed")
}

/** The way back: explicit, never inferred from signing in. The session is the same one, so nothing else changes. */
export async function restoreAccount(): Promise<Refusal> {
  const session = await getSession()
  if (!session) return SIGN_IN_AGAIN
  try {
    await edgeApi(session).post("/customer/v1/closure/restore", {}, perCustomer)
  } catch (err) {
    if (refusedWith(err, "closure-final")) {
      const on = field(err, "eraseOn")
      return { ok: false, error: CLOSURE_REFUSAL_WORDS["closure-final"](deletionDate(on, on)), stale: true }
    }
    return { ok: false, error: "We couldn't restore it just now. Please try again." }
  }
  redirect("/account?restored=1")
}
