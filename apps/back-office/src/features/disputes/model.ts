import { disputeTone, type DisputeStatus } from "@effy/shared-types"
import type { StatusTone } from "@effy/web-kit/patterns"

/** The closed status mapping (constitution V), in the console's status words. */
const TONE: Record<ReturnType<typeof disputeTone>, StatusTone> = {
  warning: "waiting",
  brand: "moving",
  success: "done",
  destructive: "problem",
  muted: "muted",
}

export const statusTone = (s: DisputeStatus): StatusTone => TONE[disputeTone(s)]

/** "$84.60", or "USD 12.00" for another currency (never converted). */
export const amountText = (amount: string, currency: string) =>
  currency === "AUD" ? `$${Number(amount).toFixed(2)}` : `${currency} ${Number(amount).toFixed(2)}`
