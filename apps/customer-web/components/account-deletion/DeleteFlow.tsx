"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"
import { ChevronRight, Coins, Package } from "lucide-react"
import { deletionDate, deletionTimeline, type ClosurePreviewDTO } from "@effy/shared-types"

import { btnClass } from "@/components/storefront/actions"
import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { capture } from "@/lib/telemetry"

import { CodeDialog } from "./CodeDialog"
import { DeletionTimeline } from "./DeletionTimeline"
import { ErasedList, KeptList } from "./lists"
import { requestClosureCode } from "./actions"

/**
 * Deleting an account (boards 12, 13, 7): review, then the code. The done page is `/account-closed`. The preview is read by
 * the page on the server; a refusal that says it is out of date reads it again.
 *
 * `orderLinks` is off for a barred customer, who can't open an order.
 */
export function DeleteFlow({
  preview,
  keepHref,
  orderLinks = true,
}: {
  preview: ClosurePreviewDTO
  /** Where "Keep my account" goes. */
  keepHref: string
  orderLinks?: boolean
}) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [masked, setMasked] = useState<string | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => capture({ name: "account_deletion_started", props: { surface: "web" } }), [])

  if (preview.blockers.length > 0) return <Blocked preview={preview} orderLinks={orderLinks} keepHref={keepHref} />

  return (
    <div className="space-y-6" data-testid="closure-flow">
      <div className="grid gap-6 md:grid-cols-2">
        <section aria-label="What happens, and when" className="rounded-lg border bg-card p-6 shadow-xs">
          <DeletionTimeline steps={deletionTimeline("review", preview.closesOn, preview.eraseOn)} />
        </section>

        <div className="space-y-6">
          {preview.pointsHeld ? (
            <Alert
              variant="muted"
              icon={Coins}
              live={false}
              title={`You'll lose ${preview.pointsHeld.toLocaleString("en-AU")} points${preview.pointsValueAmount ? ` ($${preview.pointsValueAmount})` : ""}`}
            >
              They can&apos;t be moved or paid out.
            </Alert>
          ) : null}
          <section aria-labelledby="erased-heading">
            <h2 id="erased-heading" className="mb-3 text-sm font-semibold">
              What&apos;s erased
            </h2>
            <ErasedList items={preview.erased} />
          </section>
        </div>
      </div>

      <section aria-labelledby="kept-heading" className="rounded-lg border bg-card p-6 shadow-xs">
        <h2 id="kept-heading" className="mb-4 text-sm font-semibold">
          What we keep, and why
        </h2>
        <KeptList items={preview.retained} />
      </section>

      {error && (
        <p role="alert" data-testid="closure-error" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          disabled={pending}
          aria-busy={pending}
          data-testid="closure-continue"
          onClick={() =>
            start(async () => {
              setError(null)
              const res = await requestClosureCode()
              if (res.ok) {
                capture({ name: "account_deletion_code_sent", props: { surface: "web", trigger: "first" } })
                setMasked(res.maskedDestination)
              } else if (res.stale) router.refresh()
              else setError(res.error)
            })
          }
        >
          {pending ? "Sending your code…" : "Continue"}
        </Button>
        <Link href={keepHref} className={btnClass("outline")}>
          Keep my account
        </Link>
      </div>

      <CodeDialog
        destination={masked}
        eraseOn={deletionDate(preview.eraseOn, preview.closesOn)}
        onClose={() => setMasked(null)}
        onStale={() => {
          setMasked(null)
          router.refresh()
        }}
      />
    </div>
  )
}

function Blocked({ preview, orderLinks, keepHref }: { preview: ClosurePreviewDTO; orderLinks: boolean; keepHref: string }) {
  // One date for all of them: the latest any of them can still block.
  const latest = preview.blockers.map((b) => b.clearsOn).sort().at(-1)!
  const many = preview.blockers.length > 1
  return (
    <div className="max-w-xl space-y-5" data-testid="closure-blocked">
      <h2 className="text-xl font-semibold">{many ? "You have orders on their way" : "You have an order on its way"}</h2>
      <p className="text-muted-foreground">
        You can delete your account once {many ? "they're" : "it's"} delivered, or from{" "}
        <strong className="text-foreground">{deletionDate(latest, preview.closesOn)}</strong> at the latest.
      </p>
      <ul className="divide-y rounded-lg border bg-card shadow-xs">
        {preview.blockers.map((b) => (
          <li key={b.reference}>
            {orderLinks ? (
              <Link href={b.href} className="flex min-h-14 items-center gap-3 px-4 py-3 text-sm font-medium hover:bg-muted">
                <Package aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                <span className="flex-1">Order {b.reference}</span>
                <ChevronRight aria-hidden="true" className="size-4 text-muted-foreground" />
              </Link>
            ) : (
              <span className="flex min-h-14 items-center gap-3 px-4 py-3 text-sm font-medium">
                <Package aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                Order {b.reference}
              </span>
            )}
          </li>
        ))}
      </ul>
      <Link href={keepHref} className={btnClass("outline")}>
        Back
      </Link>
    </div>
  )
}
