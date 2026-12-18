import { BarChart3, ClipboardList, LayoutDashboard, Package, Send, Settings, Undo2, Users } from "lucide-react"

import type { ShopRole } from "@effy/shared-types"
import { visibleStaffGroups, type NavItem, type StaffNavGroup } from "@effy/web-kit/console"

const NAV_GROUPS: readonly StaffNavGroup<ShopRole>[] = [
  {
    label: "Warehouse",
    items: [
      { key: "today", label: "Today", to: "/", icon: LayoutDashboard },
      {
        key: "orders-group",
        label: "Orders",
        to: "/orders",
        icon: ClipboardList,
        subs: [
          // The packing bench: the page itself, the same orders as four lanes.
          { key: "orders-queue", label: "Queue", to: "/orders" },
          { key: "orders", label: "All orders", to: "/orders", query: { view: "table" } },
          {
            key: "orders-new",
            label: "Awaiting pick",
            to: "/orders",
            query: { view: "table", tab: "new" },
            count: "/orders",
          },
          { key: "batch", label: "Today’s batch", to: "/batch" },
          { key: "buy-list", label: "Buy list", to: "/batch/buy-list" },
          { key: "pack-sheets", label: "Pack sheets", to: "/batch/pack-sheets" },
        ],
      },
      { key: "courier", label: "Courier to send", to: "/courier", icon: Send, count: "/courier" },
      { key: "returns", label: "Returned bags", to: "/returns", icon: Undo2 },
      {
        key: "catalog-group",
        label: "Catalog",
        to: "/catalog",
        icon: Package,
        subs: [
          { key: "catalog", label: "Products", to: "/catalog" },
          { key: "availability", label: "Availability", to: "/catalog/availability" },
        ],
      },
      { key: "insights", label: "Insights", to: "/insights", icon: BarChart3 },
    ],
  },
  {
    label: "Workspace",
    items: [
      // The page is the team roster, titled "Team"; the menu says what the page says.
      { key: "manager", label: "Team", to: "/manager", icon: Users, requiredRole: "shop_manager" },
      {
        key: "settings-group",
        label: "Settings",
        to: "/settings",
        icon: Settings,
        subs: [
          { key: "notifications", label: "Notifications", to: "/settings/notifications" },
          // This computer's label printer. Ungated: every operator prints labels.
          { key: "printing", label: "Printing", to: "/settings/printing" },
        ],
      },
    ],
  },
]

export function navGroups(roles: readonly ShopRole[]): StaffNavGroup<ShopRole>[] {
  return visibleStaffGroups(NAV_GROUPS, roles)
}

export const NAV: NavItem<ShopRole>[] = NAV_GROUPS.flatMap((group) =>
  group.items.flatMap((entry) =>
    (entry.subs ?? [entry]).map((leaf) => ({
      label: leaf.label,
      to: leaf.to,
      icon: entry.icon,
      group: group.label,
      requiredRole: leaf.requiredRole ?? entry.requiredRole,
      ...(leaf.query ? { search: leaf.query } : {}),
    })),
  ),
)
