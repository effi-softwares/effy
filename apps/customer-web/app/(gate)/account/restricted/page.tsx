import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"
import { Lock } from "lucide-react"
import { sellerIdentity } from "@effy/legal-content"

import { ActionLink } from "@/components/storefront/actions"
import { Alert } from "@/components/ui/alert"
import { Bone, Loading } from "@/components/ui/skeletons"
import { accountState, refusedPath } from "@/lib/account-state"
import { getSession } from "@/lib/session"

export const metadata: Metadata = {
  title: "This account can't be used",
  robots: { index: false, follow: false },
}

/** A barred customer (board 9): contact us, or delete the account - the stores require that they can. */
export default function RestrictedPage() {
  return (
    <div className="mx-auto max-w-lg text-center">
      <Suspense
        fallback={
          <Loading label="Checking your account">
            <div className="flex flex-col items-center gap-4">
              <Bone kind="block" className="size-16 rounded-full" />
              <Bone kind="title" className="w-72" />
              <Bone className="w-60" />
              <Bone kind="control" className="mt-4 w-64" />
            </div>
          </Loading>
        }
      >
        <Body />
      </Suspense>
    </div>
  )
}

async function Body() {
  const session = await getSession()
  if (!session) redirect("/sign-in?next=/account/restricted")
  const state = await accountState(session)
  if (state.kind === "open") redirect("/account")
  if (state.kind === "closing" || state.kind === "gone") redirect(refusedPath(state.kind))
  if (state.kind === "unknown") {
    return (
      <Alert variant="destructive" title="We couldn't load your account right now." className="text-left">
        Refresh the page to try again.
      </Alert>
    )
  }
  return (
    <>
      <span aria-hidden="true" className="mx-auto grid size-16 place-items-center rounded-full bg-muted">
        <Lock className="size-7" />
      </span>
      <h1 className="mt-5 text-2xl font-semibold tracking-tight sm:text-3xl">This account can&apos;t be used</h1>
      <p className="mx-auto mt-2 max-w-sm text-muted-foreground">
        If you think this is a mistake, contact us and we&apos;ll look into it.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <ActionLink href={`mailto:${sellerIdentity().supportEmail}`}>Contact us</ActionLink>
        <ActionLink href="/account/restricted/delete" variant="outline">
          Delete my account
        </ActionLink>
        <form action="/sign-out" method="post">
          <button type="submit" className="btn btn-ghost btn-md">
            Sign out
          </button>
        </form>
      </div>
    </>
  )
}
