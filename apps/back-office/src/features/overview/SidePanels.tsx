import { Link, type LinkProps } from "@tanstack/react-router"
import { CalendarDays, ClipboardCheck, Package, Search, type LucideIcon } from "lucide-react"

import { Button } from "@effy/design-system/ui"
import { Kbd } from "@effy/web-kit/patterns"

import { setCommandPaletteOpen } from "@/lib/ui-store"

import { Section } from "./Section"

const SHORTCUTS: readonly { label: string; icon: LucideIcon; keys: string; link: LinkProps }[] = [
  { label: "Go to orders", icon: Package, keys: "G O", link: { to: "/orders" } },
  { label: "Delivery days", icon: CalendarDays, keys: "G D", link: { to: "/settings/delivery/days" } },
  { label: "Review products", icon: ClipboardCheck, keys: "G R", link: { to: "/product-review" } },
]

/** The pages people go to most, with their keys. */
export function Shortcuts() {
  return (
    <Section id="ov-k-t" tour="overview.shortcuts" order={7} title="Shortcuts">
      <ul className="border-t pt-1">
        <li>
          <Button
            variant="ghost"
            className="-mx-2 w-[calc(100%+16px)] justify-start px-2 font-normal [&_svg]:text-muted-foreground"
            onClick={() => setCommandPaletteOpen(true)}
          >
            <Search aria-hidden="true" />
            Find an order or customer
            <Kbd className="ml-auto">⌘K</Kbd>
          </Button>
        </li>
        {SHORTCUTS.map((s) => (
          <li key={s.label}>
            <Button
              variant="ghost"
              className="-mx-2 w-[calc(100%+16px)] justify-start px-2 font-normal [&_svg]:text-muted-foreground"
              asChild
            >
              <Link {...s.link}>
                <s.icon aria-hidden="true" />
                {s.label}
                <Kbd className="ml-auto">{s.keys}</Kbd>
              </Link>
            </Button>
          </li>
        ))}
      </ul>
    </Section>
  )
}
