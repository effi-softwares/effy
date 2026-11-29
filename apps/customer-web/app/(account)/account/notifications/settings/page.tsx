import type { Metadata } from "next"
import { Suspense } from "react"

import { categoriesFor, type NotificationPreferencesDTO } from "@effy/shared-types"

import { NotificationSettingsForm } from "@/components/notifications/NotificationSettingsForm"
import { Breadcrumb } from "@/components/ui/misc"
import { Bone, Loading } from "@/components/ui/skeletons"
import { getNotificationPreferences } from "@/lib/customer-reads"
import { requireCustomer } from "@/lib/dal"

export const metadata: Metadata = {
  title: "Notification settings",
  robots: { index: false, follow: false },
}

export default function Page() {
  return (
    <>
      <Breadcrumb
        items={[{ label: "Account", href: "/account" }, { label: "Notifications", href: "/account/notifications" }, { label: "Settings" }]}
        className="mb-6"
      />
      <section className="space-y-6">
        <Heading />
        <Suspense fallback={<SettingsSkeleton />}>
          <Body />
        </Suspense>
      </section>
    </>
  )
}

function Heading() {
  return (
    <div className="space-y-1">
      <h2 className="text-xl font-semibold">Notification settings</h2>
      <p className="text-sm text-muted-foreground">Choose how Effy reaches you for each kind of message.</p>
    </div>
  )
}

async function Body() {
  const customer = await requireCustomer("/account/notifications/settings")
  let prefs: NotificationPreferencesDTO | null = null
  try {
    prefs = await getNotificationPreferences()
  } catch {
    prefs = null
  }
  if (!prefs) {
    return <p className="py-12 text-center text-muted-foreground">We couldn't load your settings. Refresh the page to try again.</p>
  }
  return <NotificationSettingsForm initial={prefs} email={customer.email} />
}

/** The page's own shape: every row's label is known, its answer is a bone (skeleton rule). */
function SettingsSkeleton() {
  const policies = categoriesFor("customer")
  const fixed = policies.filter((p) => p.required)
  return (
    <Loading>
      <ul className="divide-y border-y">
        {policies
          .filter((p) => !p.required)
          .map((p) => (
            <li key={p.category} className="flex min-h-15 items-center gap-4 py-3">
              <Bone kind="text" className="w-5" />
              <span className="min-w-0 flex-1 font-medium">{p.label}</span>
              <Bone kind="text" className="w-24" />
            </li>
          ))}
        <li className="flex min-h-15 items-center gap-4 py-3">
          <Bone kind="text" className="w-5" />
          <span className="min-w-0 flex-1 font-medium">{fixed.map((p) => p.label).join(", ")}</span>
          <span className="text-sm text-muted-foreground">Always on</span>
        </li>
      </ul>
    </Loading>
  )
}
