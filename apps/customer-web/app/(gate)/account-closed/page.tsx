import type { Metadata } from "next"
import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { Suspense } from "react"
import { Check } from "lucide-react"
import { deletionTimeline } from "@effy/shared-types"

import { ClearDevice } from "@/components/account-deletion/ClearDevice"
import { DeletionTimeline, DeletionTimelineSkeleton } from "@/components/account-deletion/DeletionTimeline"
import { ActionLink } from "@/components/storefront/actions"
import { Bone, Loading } from "@/components/ui/skeletons"
import { CLOSED_COOKIE } from "@/lib/session-cookies"

export const metadata: Metadata = {
  title: "Your account is closed",
  robots: { index: false, follow: false },
}

/** The end of deleting an account (board 14). It can be reached only just after one, through its ten-minute cookie. */
export default function AccountClosedPage() {
  return (
    <div className="mx-auto max-w-md text-center">
      <Suspense
        fallback={
          <Loading label="Closing your account">
            <div className="flex flex-col items-center gap-4">
              <Bone kind="block" className="size-16 rounded-full" />
              <Bone kind="title" className="w-64" />
            </div>
            <div className="mt-6 rounded-lg border bg-card p-6 text-left shadow-xs">
              <DeletionTimelineSkeleton />
            </div>
          </Loading>
        }
      >
        <Body />
      </Suspense>
    </div>
  )
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

function readClosed(raw: string | undefined): { closedOn: string; eraseOn: string; email: string } | null {
  try {
    const v = JSON.parse(raw ?? "") as { closedOn?: unknown; eraseOn?: unknown; email?: unknown }
    if (typeof v.closedOn !== "string" || typeof v.eraseOn !== "string" || typeof v.email !== "string") return null
    return DATE.test(v.closedOn) && DATE.test(v.eraseOn) ? { closedOn: v.closedOn, eraseOn: v.eraseOn, email: v.email } : null
  } catch {
    return null
  }
}

async function Body() {
  const closed = readClosed((await cookies()).get(CLOSED_COOKIE)?.value)
  if (!closed) redirect("/")
  return (
    <>
      <ClearDevice />
      <span aria-hidden="true" className="mx-auto grid size-16 place-items-center rounded-full bg-muted">
        <Check className="size-7" />
      </span>
      <h1 className="mt-5 text-2xl font-semibold tracking-tight sm:text-3xl">Your account is closed</h1>
      <p className="mt-2 text-muted-foreground">We&apos;ve emailed the details to {closed.email}.</p>
      <div className="mt-6 rounded-lg border bg-card p-6 shadow-xs">
        <DeletionTimeline steps={deletionTimeline("closed", closed.closedOn, closed.eraseOn)} />
      </div>
      <div className="mt-6">
        <ActionLink href="/">Back to shopping</ActionLink>
      </div>
    </>
  )
}
