import type { Metadata } from "next"
import Link from "next/link"
import { Mail } from "lucide-react"
import { sellerIdentity } from "@effy/legal-content"
import { DELETION_GRACE_DAYS, DELETION_ORDER_RULE, DELETION_STEPS, ERASED_ITEMS, KEPT_ITEMS, PUBLIC_DELETION_TIMELINE } from "@effy/shared-types"

import { DeletionTimeline } from "@/components/account-deletion/DeletionTimeline"
import { ErasedList, KeptList } from "@/components/account-deletion/lists"
import { ActionLink } from "@/components/storefront/actions"
import { Breadcrumb } from "@/components/ui/misc"

import { GuestDataControl } from "./GuestDataControl"

export const metadata: Metadata = {
  title: "Delete your Effy account",
  description:
    "How to permanently delete your Effy account and the personal data associated with it.",
}

/**
 * How to delete an Effy account, and what happens to the data (board 11).
 *
 * This page is public and must stay reachable without the app or a sign-in: it is the account-deletion address in the
 * Google Play listing. Google asks that it loads, names Effy, features the way to delete, and says what is deleted, what
 * is kept and for how long. Every one of those words comes from `account-deletion.ts` (122 FR-016).
 *
 * The contact address is the business's own, read from `@effy/legal-content` - never typed here.
 */
export default function DeleteAccountPage() {
  const { supportEmail } = sellerIdentity()
  return (
    <div className="container py-10">
      <Breadcrumb
        className="mb-6"
        items={[{ label: "Home", href: "/" }, { label: "Legal", href: "/legal" }, { label: "Deleting your account" }]}
      />
      <article className="mx-auto max-w-4xl space-y-8">
        <header className="space-y-5">
          <div className="space-y-3">
            <h1 className="text-3xl font-semibold tracking-tight">Delete your Effy account</h1>
            <p className="max-w-xl text-base text-muted-foreground">
              Delete your Effy account and personal data here or in the Effy app. You don&apos;t need the app installed.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {/* Signed out, this asks for a sign-in first and comes back (the proxy keeps the destination). */}
            <ActionLink href="/account/privacy/delete" prefetch={false} size="lg">
              Sign in to delete
            </ActionLink>
            <ActionLink href={`mailto:${supportEmail}?subject=Delete%20my%20account`} variant="outline" size="lg">
              <Mail aria-hidden="true" />
              Can&apos;t sign in? Email us
            </ActionLink>
          </div>
        </header>

        <div className="grid gap-4 md:grid-cols-2">
          <Panel title="What happens, and when">
            <DeletionTimeline steps={PUBLIC_DELETION_TIMELINE} />
          </Panel>
          <Panel title="How to delete">
            <ol className="list-decimal space-y-2.5 pl-5 text-sm marker:font-semibold">
              {DELETION_STEPS.map((s) => (
                <li key={s} className="pl-1">
                  {s}
                </li>
              ))}
            </ol>
            <p className="text-sm text-muted-foreground">{DELETION_ORDER_RULE}</p>
          </Panel>
          <Panel title={`Erased after ${DELETION_GRACE_DAYS} days`}>
            <ErasedList items={ERASED_ITEMS} />
          </Panel>
          <Panel title="Kept, and why">
            <KeptList items={KEPT_ITEMS} />
          </Panel>
        </div>

        <p className="text-sm text-muted-foreground">
          There is more in our{" "}
          <Link href="/legal/privacy-policy" className="text-foreground underline underline-offset-2">
            privacy policy
          </Link>
          . If you can&apos;t sign in, write to us and we&apos;ll help.
        </p>

        <GuestDataControl />
      </article>
    </div>
  )
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-lg border bg-card p-6 shadow-xs">
      <h2 className="leading-tight font-semibold">{title}</h2>
      {children}
    </section>
  )
}
