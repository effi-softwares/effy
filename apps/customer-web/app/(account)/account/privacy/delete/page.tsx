import type { Metadata } from "next"
import { Suspense } from "react"
import type { ClosurePreviewDTO } from "@effy/shared-types"

import { DeleteFlow } from "@/components/account-deletion/DeleteFlow"
import { DeleteSkeleton } from "@/components/account-deletion/DeleteSkeleton"
import { Alert } from "@/components/ui/alert"
import { Breadcrumb } from "@/components/ui/misc"
import { edgeApi, perCustomer } from "@/lib/api/edge"
import { getSession, requireCustomer } from "@/lib/dal"

export const metadata: Metadata = {
  title: "Delete your account",
  robots: { index: false, follow: false },
}

/** Board 12. */
export default function Page() {
  return (
    <>
      <Breadcrumb
        items={[
          { label: "Account", href: "/account" },
          { label: "Privacy & data", href: "/account/privacy" },
          { label: "Delete account" },
        ]}
        className="mb-6"
      />
      <h1 className="mb-6 text-2xl font-semibold tracking-tight sm:text-3xl">Delete your account</h1>
      <Suspense fallback={<DeleteSkeleton />}>
        <Body />
      </Suspense>
    </>
  )
}

async function Body() {
  await requireCustomer("/account/privacy/delete")
  const session = await getSession()
  const preview = session
    ? await edgeApi(session).get<ClosurePreviewDTO>("/customer/v1/closure", perCustomer).catch(() => null)
    : null
  if (!preview) {
    return <Alert variant="destructive" title="We couldn't load this right now.">Refresh the page to try again.</Alert>
  }
  return <DeleteFlow preview={preview} keepHref="/account/privacy" />
}
