import type { ComponentType } from "react"

import type { LinkProps } from "@tanstack/react-router"
import {
  Bell,
  CalendarDays,
  Coins,
  MapPinned,
  Route,
  ReceiptText,
  ShieldCheck,
  ShoppingCart,
  Wallet,
  Recycle,
  UserCheck,
} from "lucide-react"

import type { BackOfficeRole } from "@effy/shared-types"
import { PageHeader, SettingsLinkRow, SettingsList, SettingsPage, SettingsSection } from "@effy/web-kit/patterns"
import { useTourPage } from "@effy/web-kit/tour"

import { useSessionRoles } from "@/features/auth/useSessionRoles"

export interface SettingsEntry {
  /** The sidebar leaf it is (nav.ts), so the two lists cannot drift - `SettingsIndexScreen.test.tsx`. */
  key: string
  to: LinkProps["to"]
  label: string
  hint: string
  icon: ComponentType<{ className?: string }>
  requiredRole?: BackOfficeRole
}

export interface SettingsGroup {
  title: string
  description: string
  tour: string
  entries: SettingsEntry[]
}

/** Every settings page, in the groups the index shows them under. */
export const SETTINGS_GROUPS: readonly SettingsGroup[] = [
  {
    title: "Delivery",
    description: "When an order is delivered, what it costs, and where Effy delivers.",
    tour: "settings.delivery",
    entries: [
      {
        key: "days",
        to: "/settings/delivery/days",
        label: "Delivery days",
        hint: "The daily cut-off, orders a day, how far ahead customers choose, closed days, and delivery attempts.",
        icon: CalendarDays,
      },
      {
        key: "pricing",
        to: "/settings/delivery/pricing",
        label: "Delivery fees",
        hint: "Fee plans for Effy and courier delivery, the courier switch and estimate, the pricing point and the cost model.",
        icon: Wallet,
      },
      {
        key: "coverage",
        to: "/settings/delivery/coverage",
        label: "Coverage",
        hint: "The postcodes Effy's drivers deliver to, with their distances.",
        icon: MapPinned,
      },
      {
        key: "routing",
        to: "/settings/delivery/routing",
        label: "Routing",
        hint: "Drivers' quarters, the most drops on a route, speeds and stop times, and when exceptions raise an alert.",
        icon: Route,
      },
    ],
  },
  {
    title: "Checkout",
    description: "The rules every cart is checked against, customers' points, and how often they hear about offers.",
    tour: "settings.checkout",
    entries: [
      {
        key: "order-rules",
        to: "/settings/order-rules",
        label: "Order rules",
        hint: "The minimum spend and the limits on a single cart.",
        icon: ShoppingCart,
      },
      {
        key: "points",
        to: "/settings/points",
        label: "Points",
        hint: "What a point is worth, when points expire, and the customer-service credit limit.",
        icon: Coins,
      },
      {
        key: "notifications",
        to: "/settings/notifications",
        label: "Notification limits",
        hint: "The most promotional notifications a customer who said yes gets in a day and in a week.",
        icon: Bell,
      },
    ],
  },
  {
    title: "Business",
    description: "Effy's own details and who works in back-office.",
    tour: "settings.business",
    entries: [
      {
        key: "tax",
        to: "/settings/tax",
        label: "Tax and invoices",
        hint: "Effy's legal name and ABN, how fees are taxed, and customer tax invoices.",
        icon: ReceiptText,
        requiredRole: "admin",
      },
      {
        key: "team",
        to: "/settings/team",
        label: "Team and access",
        hint: "Everyone with a back-office account, and what each role may do.",
        icon: ShieldCheck,
        requiredRole: "admin",
      },
      {
        // 113: every role may look; only an administrator changes the abandon time.
        key: "housekeeping",
        to: "/settings/housekeeping",
        label: "Clean-ups",
        hint: "Unpaid orders closed, deleted accounts erased, old phone registrations removed - and when each last ran.",
        icon: Recycle,
      },
      {
        // 129: every role may look; only an administrator changes it.
        key: "review-access",
        to: "/settings/review-access",
        label: "Review access",
        hint: "Sign-in for App Store and Google Play reviewers, and the demo work they see.",
        icon: UserCheck,
      },
    ],
  },
]

export function visibleSettings(roles: readonly BackOfficeRole[]): SettingsGroup[] {
  return SETTINGS_GROUPS.map((g) => ({
    ...g,
    entries: g.entries.filter((e) => !e.requiredRole || roles.includes(e.requiredRole)),
  })).filter((g) => g.entries.length > 0)
}

/** Settings: every page that configures the platform, in one place (Stripe's settings home). */
export function SettingsIndexScreen() {
  useTourPage("settings", { status: "ready" })
  const groups = visibleSettings(useSessionRoles())
  return (
    <>
      <PageHeader
        title="Settings"
        description="Everything that decides how Effy runs: delivery, checkout, and the business."
      />
      <SettingsPage>
        {groups.map((g) => (
          <SettingsSection key={g.title} tour={g.tour} title={g.title} description={g.description}>
            <SettingsList>
              {g.entries.map((e) => (
                <SettingsLinkRow key={e.key} link={{ to: e.to }} icon={e.icon} label={e.label} hint={e.hint} />
              ))}
            </SettingsList>
          </SettingsSection>
        ))}
      </SettingsPage>
    </>
  )
}
