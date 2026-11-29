"use client"

import { useEffect } from "react"

import { resetCart } from "@/lib/cart-store"
import { clearRecentlyViewed } from "@/lib/recently-viewed"
import { MERGE_NOTICE_KEY } from "@/lib/saved-merge"
import { resetSaved } from "@/lib/saved-store"
import { capture, resetIdentity } from "@/lib/telemetry"

/** What this browser still holds of the account that was just closed (122 FR-010). */
export function ClearDevice() {
  useEffect(() => {
    resetCart()
    resetSaved()
    clearRecentlyViewed()
    try {
      window.sessionStorage.removeItem(MERGE_NOTICE_KEY)
    } catch {
      // storage disabled: there is nothing to forget.
    }
    capture({ name: "account_deleted", props: { surface: "web" } })
    resetIdentity()
  }, [])
  return null
}
