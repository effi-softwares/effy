import { useNavigate } from "@tanstack/react-router"

import { BarChart3, ChevronRight, Download, PackagePlus, Plus, Printer, ShoppingCart, type LucideIcon } from "lucide-react"

import { Button, toast } from "@effy/design-system/ui"
import { ResponsiveSheet } from "@effy/web-kit/patterns"

import { track } from "@/lib/telemetry"

import { exportOrdersCsv } from "@/features/fulfillment/exportOrders"

import { PRINT_BLOCKED, printPackSheets } from "@/features/batch/printPackSheets"

export function QuickActionsSheet({
  open,
  onOpenChange,
  awaitingPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  awaitingPick: number
}) {
  const navigate = useNavigate()

  const close = () => onOpenChange(false)

  const groups: Array<{
    label: string
    items: Array<{ icon: LucideIcon; title: string; description: string; run: () => void }>
  }> = [
    {
      label: "Create",
      items: [
        {
          icon: Plus,
          title: "New product",
          description: "Four steps: details, pricing, inventory, visibility.",
          run: () => {
            close()
            track({ name: "quick_action_used", action: "new_product" })
            void navigate({ to: "/catalog/new" })
          },
        },
      ],
    },
    {
      label: "Fulfilment",
      items: [
        {
          icon: Printer,
          title: "Print pack sheets",
          description: `One sheet per package in today’s batch · ${awaitingPick} ${awaitingPick === 1 ? "order is" : "orders are"} waiting to be picked.`,
          run: () => {
            close()
            track({ name: "quick_action_used", action: "print_pack_sheets" })
            void printLists()
          },
        },
        {
          icon: PackagePlus,
          title: "Receive stock",
          description: "Count units into a product and its variants.",
          run: () => {
            close()
            track({ name: "quick_action_used", action: "receive_stock" })
            toast("Pick a product to receive stock into")
            void navigate({ to: "/catalog" })
          },
        },
        {
          icon: ShoppingCart,
          title: "Open the buy list",
          description: "What to buy from suppliers for today’s batch.",
          run: () => {
            close()
            track({ name: "quick_action_used", action: "buy_list" })
            void navigate({ to: "/batch/buy-list" })
          },
        },
      ],
    },
    {
      label: "Customers and reporting",
      items: [
        {
          icon: Download,
          title: "Export orders",
          description: "CSV of everything matching the current filters.",
          run: () => {
            close()
            track({ name: "quick_action_used", action: "export_orders" })
            void exportOrders()
          },
        },
        {
          icon: BarChart3,
          title: "Open insights",
          description: "Sales, products, stock and how fast orders leave.",
          run: () => {
            close()
            track({ name: "quick_action_used", action: "open_insights" })
            void navigate({ to: "/insights" })
          },
        },
      ],
    },
  ]

  return (
    <ResponsiveSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Quick actions"
      description="Everything you start from here."
    >
      {groups.map((group) => (
        <section key={group.label} className="grid gap-1">
          <h3 className="px-2 pt-1 text-xs font-medium text-muted-foreground">{group.label}</h3>
          {group.items.map((item) => (
            <Button
              key={item.title}
              type="button"
              variant="ghost"
              onClick={item.run}
              className="h-auto min-h-14 justify-start gap-3 px-2 py-2 text-left whitespace-normal"
            >
              <item.icon aria-hidden="true" className="text-muted-foreground" />
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{item.title}</span>
                <span className="block font-normal text-muted-foreground">{item.description}</span>
              </span>
              <ChevronRight aria-hidden="true" className="text-muted-foreground" />
            </Button>
          ))}
        </section>
      ))}
    </ResponsiveSheet>
  )
}

export async function exportOrders(): Promise<void> {
  try {
    const exported = await exportOrdersCsv({})
    toast(`Exported ${exported} ${exported === 1 ? "order" : "orders"}`)
  } catch {
    toast("The export couldn't be built. Try again in a moment.")
  }
}

/** Prints a pack sheet for every package in today's batch (134: every page, never capped). */
export async function printLists(): Promise<void> {
  try {
    const { found, printed } = await printPackSheets({})
    if (found === 0) {
      toast("Nothing in today’s batch to pack")
      return
    }
    if (printed === 0) {
      toast(PRINT_BLOCKED)
      return
    }
    toast(`${printed} ${printed === 1 ? "pack sheet" : "pack sheets"} sent to printer`)
  } catch {
    toast("Pack sheets couldn't be printed. Try again in a moment.")
  }
}
