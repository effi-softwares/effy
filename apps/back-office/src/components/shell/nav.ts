import type { LinkProps } from "@tanstack/react-router"
import {
  BadgePercent,
  ReceiptText,
  ShieldCheck,
  Recycle,
  ShoppingCart,
  Boxes,
  ClipboardCheck,
  Contact,
  LayoutDashboard,
  ListTree,
  MapPinned,
  Package,
  Settings,
  Send,
  Warehouse,
  Truck,
  PanelTop,
  Route,
  TriangleAlert,
  UserCheck,
} from "lucide-react"

import type { BackOfficeRole } from "@effy/shared-types"
import {
  staffActiveKey,
  staffLinkOf,
  staffLocate,
  visibleStaffGroups,
  type StaffNavGroup,
  type StaffNavLeaf,
  type Where,
} from "@effy/web-kit/console"

export type NavCountKey = "feedback" | "review" | "deliverability"

type NavLeaf = StaffNavLeaf<BackOfficeRole, NavCountKey>
export type NavGroup = StaffNavGroup<BackOfficeRole, NavCountKey>

export const DEFAULT_TAB: Readonly<Record<string, string>> = {
  "/customers": "customers",
}

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    label: "Operations",
    items: [
      { key: "overview", label: "Overview", to: "/", icon: LayoutDashboard },
      {
        key: "orders-group",
        label: "Orders",
        to: "/orders",
        icon: Package,
        subs: [
          { key: "orders", label: "All orders", to: "/orders" },
          // How bags changed hands, and what went wrong.
          { key: "handover-report", label: "Hand-over report", to: "/reports/handovers" },
          // Pilot fixes 27-28: driver hours and the money exports.
          { key: "reports-exports", label: "Exports", to: "/reports/exports" },
          // 130: card payments a customer's bank disputed.
          { key: "disputes", label: "Disputes", to: "/orders/disputes", requiredAnyRole: ["admin", "manager"] },
        ],
      },
      // 135: the day's runs and routes, and what missed its day.
      { key: "dispatch", label: "Dispatch", to: "/dispatch", icon: Route },
      { key: "exceptions", label: "Exceptions", to: "/exceptions", icon: TriangleAlert },
    ],
  },
  {
    label: "People",
    items: [
      {
        key: "customers-group",
        label: "Customers",
        to: "/customers",
        icon: Contact,
        subs: [
          { key: "customers", label: "Customers", to: "/customers", tab: "customers" },
          { key: "feedback", label: "Feedback", to: "/feedback", count: "feedback" },
          // Addresses that bounce - work to do, not a setting.
          { key: "deliverability", label: "Email deliverability", to: "/deliverability", count: "deliverability" },
        ],
      },
      {
        key: "fleet-group",
        label: "Fleet",
        to: "/drivers",
        icon: Truck,
        subs: [
          { key: "drivers", label: "Drivers", to: "/drivers" },
          { key: "vehicles", label: "Vehicles", to: "/vehicles" },
          { key: "phones", label: "Phones", to: "/phones" },
        ],
      },
      { key: "warehouses", label: "Warehouses", railLabel: "Warehouse", to: "/warehouses", icon: Warehouse },
      // 112: what Effy sends from back-office to customers, drivers and shops.
      { key: "messages", label: "Messages", to: "/messages", icon: Send },
    ],
  },
  {
    label: "Catalogue",
    items: [
      {
        key: "products-group",
        label: "Products",
        to: "/products",
        icon: Boxes,
        subs: [
          { key: "products", label: "All products", to: "/products" },
          { key: "product-imports", label: "Imports", to: "/products/imports", requiredAnyRole: ["admin", "manager"] },
        ],
      },
      {
        key: "review-group",
        label: "Product review",
        to: "/product-review",
        icon: ClipboardCheck,
        subs: [
          { key: "review", label: "Queue", to: "/product-review", count: "review" },
          { key: "missing-details", label: "Missing details", to: "/product-review/missing-details" },
        ],
      },
      { key: "taxonomy", label: "Categories & attributes", to: "/taxonomy", icon: ListTree },
      { key: "promotions", label: "Promotions", to: "/promotions", icon: BadgePercent },
      { key: "home-hero", label: "Home hero", to: "/home-hero", icon: PanelTop },
    ],
  },
  {
    label: "Settings",
    items: [
      {
        key: "delivery-group",
        label: "Delivery",
        to: "/settings/delivery/coverage",
        icon: MapPinned,
        subs: [
          { key: "days", label: "Delivery days", to: "/settings/delivery/days" },
          { key: "pricing", label: "Delivery fees", to: "/settings/delivery/pricing" },
          { key: "coverage", label: "Coverage", to: "/settings/delivery/coverage" },
          // 135: drivers' quarters and the route engine's values.
          { key: "routing", label: "Routing", to: "/settings/delivery/routing" },
        ],
      },
      {
        key: "checkout-group",
        label: "Checkout",
        to: "/settings/order-rules",
        icon: ShoppingCart,
        subs: [
          { key: "order-rules", label: "Order rules", to: "/settings/order-rules" },
          { key: "points", label: "Points", to: "/settings/points" },
          // 111 - how often customers who said yes hear about offers and news.
          { key: "notifications", label: "Notification limits", to: "/settings/notifications" },
        ],
      },
      // Effy's tax identity and the tax-invoice switch.
      { key: "tax", label: "Tax and invoices", to: "/settings/tax", icon: ReceiptText, requiredRole: "admin" },
      { key: "team", label: "Team and access", to: "/settings/team", icon: ShieldCheck, requiredRole: "admin" },
      // 113 - the jobs that run by themselves, and the abandon time. Every role may look.
      { key: "housekeeping", label: "Clean-ups", to: "/settings/housekeeping", icon: Recycle },
      // 129 - store reviewers' sign-in, the review accounts and their demo work. Every role may look.
      { key: "review-access", label: "Review access", to: "/settings/review-access", icon: UserCheck },
      // Every settings page, grouped and explained, last (features/settings/SettingsIndexScreen.tsx - kept in step by its test).
      { key: "settings", label: "All settings", to: "/settings", icon: Settings },
    ],
  },
]

export function visibleGroups(groups: readonly NavGroup[], roles: readonly BackOfficeRole[]): NavGroup[] {
  return visibleStaffGroups(groups, roles)
}

export function activeKey(groups: readonly NavGroup[], where: Where): string | null {
  return staffActiveKey(groups, where, DEFAULT_TAB)
}

export function locate(groups: readonly NavGroup[], key: string | null) {
  return staffLocate(groups, key)
}

export function linkOf(leaf: NavLeaf): LinkProps {
  return staffLinkOf(leaf)
}
