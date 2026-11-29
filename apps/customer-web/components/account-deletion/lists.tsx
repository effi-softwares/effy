import { Camera, CreditCard, Heart, MapPin, MessageSquare, ReceiptText, ShieldCheck, ShoppingCart, UserRound } from "lucide-react"
import type { LucideIcon } from "lucide-react"
import type { ErasedItemDTO, RetainedItemDTO } from "@effy/shared-types"

/** What is erased, and what is kept and why. The words come from the one statement (`account-deletion.ts`). */
const ICONS: Record<string, LucideIcon> = {
  profile: UserRound,
  addresses: MapPin,
  cards: CreditCard,
  saved: Heart,
  "cart-points": ShoppingCart,
  messages: MessageSquare,
  orders: ReceiptText,
  photos: Camera,
  misuse: ShieldCheck,
}

export function ErasedList({ items }: { items: readonly ErasedItemDTO[] }) {
  return (
    <ul className="grid grid-cols-1 gap-x-3 gap-y-2.5 text-sm min-[400px]:grid-cols-2">
      {items.map((i) => {
        const Icon = ICONS[i.key]
        return (
          <li key={i.key} className="flex items-center gap-2">
            {Icon && <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />}
            {i.label}
          </li>
        )
      })}
    </ul>
  )
}

export function KeptList({ items }: { items: readonly RetainedItemDTO[] }) {
  return (
    <ul className="divide-y">
      {items.map((i) => {
        const Icon = ICONS[i.key]
        return (
          <li key={i.key} className="flex gap-3 py-3 first:pt-0 last:pb-0">
            {Icon && <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />}
            <span className="min-w-0 text-sm">
              <span className="block font-medium">{i.title}</span>
              <span className="mt-0.5 block text-muted-foreground">{i.reason}</span>
            </span>
          </li>
        )
      })}
    </ul>
  )
}
