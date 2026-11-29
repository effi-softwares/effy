"use client"

import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"

import { restoreAccount } from "@/components/account-deletion/actions"
import { Button } from "@/components/ui/button"
import { capture } from "@/lib/telemetry"

/** Restore is an act, never inferred from signing in. `children` is the other choice. */
export function RestoreForm({ canRestore, children }: { canRestore: boolean; children: React.ReactNode }) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => capture({ name: "account_restore_shown", props: { surface: "web" } }), [])

  return (
    <>
      {error && (
        <p role="alert" data-testid="restore-error" className="mb-4 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-3">
        {canRestore && (
          <Button
            type="button"
            disabled={pending}
            aria-busy={pending}
            data-testid="restore-account"
            onClick={() =>
              start(async () => {
                setError(null)
                // On success this redirects.
                const res = await restoreAccount()
                if (!res) return
                setError(res.error)
                // The date has passed since the page was read: show that page.
                if (res.stale) router.refresh()
              })
            }
          >
            {pending ? "Restoring…" : "Restore my account"}
          </Button>
        )}
        {children}
      </div>
    </>
  )
}
