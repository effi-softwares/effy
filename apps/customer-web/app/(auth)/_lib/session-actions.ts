"use server"

import { accountState, refusedPath } from "@/lib/account-state"
import { startSession } from "@/lib/session"

export interface StartedSession {
  result: "started" | "refused" | "unavailable"
  /** 122: where to go instead, for an account that can't be used (being deleted, or barred). */
  goTo: string | null
}

/**
 * Starts the session from the tokens the browser was just issued. A Server Action, not a route handler:
 * setting cookies here clears the router's route cache, which still holds pages the proxy redirected to
 * sign-in. Next refuses an action from another origin (login CSRF).
 *
 * It also asks whether the account may be used: someone signing in from Home meets no page that would. A check that
 * fails says nothing and stops nothing - signing in worked.
 */
export async function startSessionAction(tokens: {
  idToken: string
  accessToken: string
  refreshToken: string
}): Promise<StartedSession> {
  const { idToken, accessToken, refreshToken } = tokens ?? {}
  if (typeof idToken !== "string" || typeof accessToken !== "string" || typeof refreshToken !== "string") {
    return { result: "refused", goTo: null }
  }

  try {
    if (!(await startSession({ idToken, accessToken, refreshToken }))) return { result: "refused", goTo: null }
  } catch (err) {
    console.error("[session] could not verify a new session:", (err as Error).message)
    return { result: "unavailable", goTo: null }
  }

  const state = await accountState({ idToken, accessToken })
  return { result: "started", goTo: state.kind === "open" || state.kind === "unknown" ? null : refusedPath(state.kind) }
}
