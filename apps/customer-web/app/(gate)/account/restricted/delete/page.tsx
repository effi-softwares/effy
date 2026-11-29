import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"

import { DeleteFlow } from "@/components/account-deletion/DeleteFlow"
import { DeleteSkeleton } from "@/components/account-deletion/DeleteSkeleton"
import { Alert } from "@/components/ui/alert"
import { accountState, refusedPath } from "@/lib/account-state"
import { getSession } from "@/lib/session"

export const metadata: Metadata = {
  title: "Delete your account",
  robots: { index: false, follow: false },
}

/** A barred customer's way to delete: the same flow, and nothing else of the account. */
export default function RestrictedDeletePage() {
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="mb-6 text-2xl font-semibold tracking-tight sm:text-3xl">Delete your account</h1>
      <Suspense fallback={<DeleteSkeleton />}>
        <Body />
      </Suspense>
    </div>
  )
}

async function Body() {
  const session = await getSession()
  if (!session) redirect("/sign-in?next=/account/restricted/delete")
  const state = await accountState(session)
  if (state.kind === "open") redirect("/account/privacy/delete")
  if (state.kind === "closing" || state.kind === "gone") redirect(refusedPath(state.kind))
  if (state.kind === "unknown") {
    return <Alert variant="destructive" title="We couldn't load this right now.">Refresh the page to try again.</Alert>
  }
  return <DeleteFlow preview={state.preview} keepHref="/account/restricted" orderLinks={false} />
}
