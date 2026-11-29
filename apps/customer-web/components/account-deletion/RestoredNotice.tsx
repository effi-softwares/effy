"use client"

import { useEffect } from "react"

import { Alert } from "@/components/ui/alert"
import { capture } from "@/lib/telemetry"

/** The way back from deleting, said once (board 6's words). */
export function RestoredNotice() {
  useEffect(() => {
    capture({ name: "account_restored", props: { surface: "web" } })
    // A refresh or a bookmark must not say it again.
    window.history.replaceState(null, "", "/account")
  }, [])
  return (
    <Alert variant="success" title="Your account is back" data-testid="account-restored">
      Everything is as you left it. Nothing will be erased.
    </Alert>
  )
}
