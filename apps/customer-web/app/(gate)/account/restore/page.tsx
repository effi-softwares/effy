import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { Suspense } from "react"
import { Trash2 } from "lucide-react"
import { daysLeftSpoken, daysLeftWords, deletionDate, DELETION_GRACE_DAYS } from "@effy/shared-types"

import { Alert } from "@/components/ui/alert"
import { Bone, Loading } from "@/components/ui/skeletons"
import { accountState, refusedPath } from "@/lib/account-state"
import { getSession } from "@/lib/session"

import { RestoreForm } from "./RestoreForm"

export const metadata: Metadata = {
  title: "Restore your account",
  robots: { index: false, follow: false },
}

/** Signing in during the 30 days (board 15), or after them (board 8). */
export default function RestorePage() {
  return (
    <div className="mx-auto max-w-lg text-center">
      <Suspense fallback={<RestoreSkeleton />}>
        <Body />
      </Suspense>
    </div>
  )
}

async function Body() {
  const session = await getSession()
  if (!session) redirect("/sign-in?next=/account/restore")

  const state = await accountState(session)
  if (state.kind === "open") redirect("/account")
  if (state.kind === "barred") redirect(refusedPath("barred"))
  // Never "deleted" on a failed read.
  if (state.kind === "unknown") {
    return (
      <Alert variant="destructive" title="We couldn't load your account right now." className="text-left">
        Refresh the page to try again.
      </Alert>
    )
  }

  const request = state.preview.activeRequest!
  const erase = deletionDate(request.eraseOn, state.preview.closesOn)

  if (state.kind === "gone") {
    return (
      <>
        <span aria-hidden="true" className="mx-auto grid size-16 place-items-center rounded-full bg-muted">
          <Trash2 className="size-7" />
        </span>
        <h1 className="mt-5 text-2xl font-semibold tracking-tight sm:text-3xl">This account was deleted</h1>
        <p className="mx-auto mt-2 max-w-sm text-muted-foreground">
          The restore date was {erase}, so it can&apos;t be brought back. You can create a new account with the same email
          from tomorrow.
        </p>
        <div className="mt-6 flex justify-center">
          <SignOut label="Shop as a guest" primary />
        </div>
      </>
    )
  }

  return (
    <>
      <p className="text-sm text-muted-foreground">Welcome back{state.preview.givenName ? `, ${state.preview.givenName}` : ""}</p>
      <h1 className="mx-auto mt-1 max-w-sm text-2xl font-semibold tracking-tight text-balance sm:text-3xl">
        Your account will be erased on {erase}
      </h1>
      <p className="sr-only">{daysLeftSpoken(request.daysLeft)}</p>
      <div aria-hidden="true" className="mt-6">
        {request.daysLeft > 0 && <span className="block text-6xl leading-none font-semibold tracking-tighter">{request.daysLeft}</span>}
        <span className="mt-2 block text-muted-foreground">{daysLeftWords(request.daysLeft)}</span>
        <span className="mx-auto mt-4 block h-1.5 w-48 overflow-hidden rounded-full bg-muted">
          <span
            className="block h-full rounded-full bg-primary"
            style={{ width: `${Math.round((Math.min(request.daysLeft, DELETION_GRACE_DAYS) / DELETION_GRACE_DAYS) * 100)}%` }}
          />
        </span>
      </div>
      {request.canRestore && (
        <p className="mt-6 text-sm text-muted-foreground">
          Restoring brings back your points, saved items, addresses, cards and orders.
        </p>
      )}
      <div className="mt-8">
        <RestoreForm canRestore={request.canRestore}>
          <SignOut label="Sign out and keep deleting" />
        </RestoreForm>
      </div>
    </>
  )
}

/** The ordinary sign-out (`POST /sign-out`), as a plain form. */
function SignOut({ label, primary = false }: { label: string; primary?: boolean }) {
  return (
    <form action="/sign-out" method="post">
      <button type="submit" className={primary ? "btn btn-primary btn-md" : "btn btn-ghost btn-md"}>
        {label}
      </button>
    </form>
  )
}

function RestoreSkeleton() {
  return (
    <Loading label="Checking your account">
      <div className="flex flex-col items-center gap-4">
        <Bone kind="small" className="w-32" />
        <Bone kind="title" className="w-72" />
        <Bone kind="block" className="mt-2 h-16 w-20" />
        <Bone className="w-40" />
        <Bone kind="control" className="mt-4 w-44" />
      </div>
    </Loading>
  )
}
