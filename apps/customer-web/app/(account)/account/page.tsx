import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Suspense } from "react"
import { CircleHelp, CreditCard, Heart, Lock, MapPin, Pencil, ShieldCheck, Tag } from "lucide-react"
import { DELIVERY_TYPE_WORDS, type PaymentMethodDTO, OPERATING_TZ } from "@effy/shared-types"

import { CoverageNote } from "@/app/(account)/addresses/_components/CoverageNote"
import { RestoredNotice } from "@/components/account-deletion/RestoredNotice"
import { btnClass } from "@/components/storefront/actions"
import { Badge } from "@/components/ui/badge"
import { Card } from "@/components/ui/card"
import { Breadcrumb } from "@/components/ui/misc"
import { Bone, Loading } from "@/components/ui/skeletons"
import { edgeApi, perCustomer } from "@/lib/api/edge"
import { defaultAddress, getAddresses, getOrders, getPoints, getSavedItems } from "@/lib/customer-reads"
import { getSession, requireCustomer } from "@/lib/dal"
import { formatMoney } from "@/lib/money"

import { parseTab, tabHref } from "./tabs"

export const metadata: Metadata = {
  title: "Your account",
  robots: { index: false, follow: false },
}

/** Account overview. An old `?tab=` link is redirected to that section's page. */
export default function AccountPage({ searchParams }: { searchParams: Promise<{ tab?: string; restored?: string }> }) {
  return (
    <>
      <Breadcrumb items={[{ label: "Account", href: "/account" }, { label: "Overview" }]} className="mb-6" />
      <Suspense fallback={<OverviewSkeleton />}>
        <Overview searchParams={searchParams} />
      </Suspense>
    </>
  )
}

const DATE = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "long", year: "numeric", timeZone: OPERATING_TZ })
const SHORT = new Intl.DateTimeFormat("en-AU", { day: "numeric", month: "short", year: "numeric", timeZone: OPERATING_TZ })

function day(iso: string | null | undefined, fmt: Intl.DateTimeFormat): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : fmt.format(d)
}

/** Every tile fails alone: five independent reads; a failed one says nothing and touches no other. */
async function Overview({ searchParams }: { searchParams: Promise<{ tab?: string; restored?: string }> }) {
  const { tab: tabParam, restored } = await searchParams
  const tab = parseTab(tabParam)
  if (tab) redirect(tabHref(tab))

  const customer = await requireCustomer("/account")
  const session = await getSession()
  const api = session ? edgeApi(session) : null

  const [orders, points, saved, addresses, cards] = await Promise.all([
    getOrders().catch(() => null),
    getPoints().catch(() => null),
    getSavedItems().catch(() => null),
    getAddresses().catch(() => null),
    api
      ?.get<{ paymentMethods: PaymentMethodDTO[] }>("/commerce/v1/payment-methods", perCustomer)
      .then((r) => r.paymentMethods ?? [])
      .catch(() => null) ?? null,
  ])

  const address = defaultAddress(addresses)
  const card = cards?.find((c) => c.isDefault) ?? cards?.[0] ?? null
  const recent = (orders ?? []).slice(0, 3)
  const savedCount = Array.isArray(saved) ? saved.length : null
  const drops = Array.isArray(saved) ? saved.filter((s) => s.priceDropped).length : 0
  const since = day(customer.createdAt, DATE)
  const balance = points ? Number(points.points) : null

  return (
    <div className="space-y-6">
      {/* 122: the way back from deleting (board 6's words). */}
      {restored === "1" && <RestoredNotice />}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Hi {customer.givenName ?? "there"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {customer.email}
            {since ? ` · Member since ${since}` : ""}
          </p>
        </div>
        <Link href="/account/personal" className={btnClass("outline", "md")}>
          <Pencil aria-hidden="true" />
          Edit profile
        </Link>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="gap-2 p-6 lg:col-span-2">
          {recent[0] ? (
            <>
              <p className="text-xs text-muted-foreground">Latest order · {recent[0].orderNumber}</p>
              <p className="text-xl font-semibold">
                {recent[0].itemCount} {recent[0].itemCount === 1 ? "item" : "items"} ·{" "}
                {formatMoney(recent[0].grandTotalAmount, recent[0].currency)}
              </p>
              {recent[0].delivery && (
                <CoverageNote coverage={recent[0].delivery.type} />
              )}
              <Link href={`/orders/${recent[0].id}`} className={btnClass("primary", "md", "mt-3 self-start")}>
                Track
              </Link>
            </>
          ) : (
            <>
              <p className="text-xl font-semibold">No orders yet</p>
              <p className="text-sm text-muted-foreground">When you place one, you can follow it from here.</p>
              <Link href="/" className={btnClass("primary", "md", "mt-3 self-start")}>
                Start shopping
              </Link>
            </>
          )}
        </Card>

        <Card className="gap-1 p-6">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Effy points</p>
          {balance !== null && points ? (
            <>
              <p className="text-4xl font-bold tracking-tight tabular-nums">{balance.toLocaleString("en-AU")}</p>
              <p className="text-sm text-muted-foreground">
                worth {formatMoney(points.valueAmount, "AUD")}
                {points.nextExpiry
                  ? ` · ${Number(points.nextExpiry.points).toLocaleString("en-AU")} can be used until ${day(points.nextExpiry.date, SHORT) ?? points.nextExpiry.date}`
                  : ""}
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">We couldn&rsquo;t load your points just now.</p>
          )}
          <p className="mt-auto pt-3 text-xs text-muted-foreground">
            Points are credit from Effy. They have no cash value.{" "}
            <Link href="/account/points" className="text-primary underline underline-offset-4">
              History
            </Link>
          </p>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Tile href="/saved" Icon={Heart} title="Saved items">
          {savedCount === null ? (
            "We couldn't load these just now."
          ) : savedCount === 0 ? (
            "Nothing saved yet."
          ) : (
            <>
              {savedCount} saved
              {drops > 0 && (
                <>
                  {" · "}
                  <span className="font-medium text-brand">
                    {drops} price {drops === 1 ? "drop" : "drops"}
                  </span>
                </>
              )}
            </>
          )}
        </Tile>
        <Tile href="/addresses" Icon={MapPin} title="Default address">
          {address ? (
            <>
              {address.label ?? address.recipientName} · {address.line1}, {address.city} {address.postalCode}
              <CoverageNote coverage={address.coverage} className="mt-1" />
            </>
          ) : (
            "No address yet. Add one to see who delivers to you."
          )}
        </Tile>
        <Tile href="/account/payment" Icon={CreditCard} title="Default card">
          {card ? (
            <span className="inline-flex items-center gap-2">
              <Badge variant="outline" className="uppercase">
                {card.brand}
              </Badge>
              •••• {card.last4} · Expires {String(card.expMonth).padStart(2, "0")} / {String(card.expYear).slice(-2)}
            </span>
          ) : (
            "No saved card. Cards are added when you pay."
          )}
        </Tile>
      </div>

      <Card padded={false} className="p-6">
        <div className="flex items-center justify-between gap-4">
          <h2 className="font-semibold">Recent orders</h2>
          <Link href="/orders" className="text-sm font-medium text-primary underline underline-offset-4">
            View all
          </Link>
        </div>
        {recent.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">
            {orders === null ? "We couldn't load your orders just now." : "You haven't placed any orders yet."}
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            {/* The date column is dropped on a phone so the table fits instead of scrolling sideways. */}
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-muted-foreground">
                  <th scope="col" className="py-2 pr-4 font-medium">Order</th>
                  <th scope="col" className="py-2 pr-4 font-medium max-sm:hidden">Placed</th>
                  <th scope="col" className="py-2 pr-4 text-right font-medium">Total</th>
                  <th scope="col" className="py-2"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {recent.map((o) => (
                  <tr key={o.id}>
                    <td className="py-3 pr-4">
                      <span className="font-medium">{o.orderNumber}</span>
                      <span className="block text-xs text-muted-foreground">
                        {o.itemCount} {o.itemCount === 1 ? "item" : "items"}
                        {` · ${DELIVERY_TYPE_WORDS[o.delivery.type]}`}
                      </span>
                    </td>
                    <td className="py-3 pr-4 max-sm:hidden">{day(o.placedAt, SHORT) ?? "-"}</td>
                    <td className="py-3 pr-4 text-right tabular-nums">{formatMoney(o.grandTotalAmount, o.currency)}</td>
                    <td className="py-3 text-right">
                      <Link href={`/orders/${o.id}`} className="font-medium hover:underline">
                        View<span className="sr-only"> order {o.orderNumber}</span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <section aria-labelledby="quick-links">
        <h2 id="quick-links" className="mb-3 text-sm font-semibold">
          Quick links
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            { href: "/account/security", label: "Change password", Icon: Lock },
            { href: "/help", label: "Get help", Icon: CircleHelp },
            { href: "/offers", label: "Offers", Icon: Tag },
            { href: "/account/privacy", label: "Privacy & data", Icon: ShieldCheck },
          ].map(({ href, label, Icon }) => (
            <li key={href}>
              <Link href={href} className={btnClass("outline", "lg", "w-full")}>
                <Icon aria-hidden="true" />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}

function Tile({
  href,
  Icon,
  title,
  children,
}: {
  href: string
  Icon: typeof Heart
  title: string
  children: React.ReactNode
}) {
  return (
    <Card className="relative gap-2 p-6">
      <Icon aria-hidden="true" className="size-5" />
      <h2 className="font-semibold">
        <Link href={href} className="after:absolute after:inset-0">
          {title}
        </Link>
      </h2>
      <div className="text-sm text-muted-foreground">{children}</div>
    </Card>
  )
}

/** The overview while its five reads run: the same greeting, cards, tiles and orders table, with bones for values. */
function OverviewSkeleton() {
  return (
    <Loading label="Loading your account">
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-2">
            <Bone kind="title" className="w-48" />
            <Bone className="w-64 max-w-full" />
          </div>
          <Bone kind="control" className="w-32" />
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="gap-2 p-6 lg:col-span-2">
            <Bone kind="small" className="w-36" />
            <Bone kind="heading" className="w-48" />
            <Bone kind="control" className="mt-3 w-24" />
          </Card>
          <Card className="gap-1 p-6">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Effy points</p>
            <Bone className="my-1 h-10 w-24" />
            <Bone className="w-40" />
          </Card>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {[
            { Icon: Heart, title: "Saved items" },
            { Icon: MapPin, title: "Default address" },
            { Icon: CreditCard, title: "Default card" },
          ].map(({ Icon, title }) => (
            <Card key={title} className="gap-2 p-6">
              <Icon aria-hidden="true" className="size-5" />
              <h2 className="font-semibold">{title}</h2>
              <Bone className="w-3/4" />
            </Card>
          ))}
        </div>
        <Card padded={false} className="p-6">
          <h2 className="font-semibold">Recent orders</h2>
          <ul className="mt-4 divide-y">
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex items-center justify-between gap-4 py-3">
                <Bone className="w-28" />
                <Bone className="w-20 max-sm:hidden" />
                <Bone kind="price" />
              </li>
            ))}
          </ul>
        </Card>
      </div>
    </Loading>
  )
}
