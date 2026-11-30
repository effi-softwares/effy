import { queryOptions } from "@tanstack/react-query"

import { isDomainError } from "@effy/api-client"
import { PHONE_ERROR_WORDS } from "@effy/shared-types"

import * as repo from "./repo"

export const PHONES_ROOT = ["phones"] as const

export const phoneQuery = (id: string) =>
  queryOptions({ queryKey: [...PHONES_ROOT, "detail", id], queryFn: () => repo.getPhone(id) })

/** Re-read on the `phones` update (071): never on a timer. */
export const codeQuery = (codeId: string) =>
  queryOptions({ queryKey: [...PHONES_ROOT, "code", codeId], queryFn: () => repo.getCode(codeId) })

/** What a refused phone or PIN change says. */
export function phoneErrorText(err: unknown): string {
  if (!isDomainError(err)) return "That did not go through. Try again."
  const reason = err.type?.split("/").pop()?.replaceAll("-", "_") ?? ""
  if (reason in PHONE_ERROR_WORDS) return PHONE_ERROR_WORDS[reason as keyof typeof PHONE_ERROR_WORDS]
  if (err.kind === "forbidden") return "This needs a manager or an administrator."
  if (err.kind === "not-found") return "That no longer exists. Reload the page."
  if (err.kind === "unavailable") return "The service is waking up or unreachable. Try again in a moment."
  return "That did not go through. Try again."
}
