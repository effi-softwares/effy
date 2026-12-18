import { Alert, AlertDescription } from "@effy/design-system/ui"

import { DesignSheet } from "@/components/console/DesignSheet"

import { lineCodes } from "../codes"
import { pickModeOf, type OrderDetail } from "../orderConsole"
import { useSetPicks, useTransitionFulfillment } from "../queries"

export function FulfilDialog({
  detail,
  open,
  onOpenChange,
}: {
  detail: OrderDetail
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const transition = useTransitionFulfillment(detail.id)
  const picks = useSetPicks(detail.id)
  // 134: the order goes out whole. Marking it ready ticks every line not yet in full: what was not on the shelf is
  // bought from the supplier first; an order that can't be had at all is Can't supply, never packed short.
  const notFull = detail.lines.filter((l) => pickModeOf(l) !== "full")

  async function save() {
    if (notFull.length > 0) {
      await picks.mutateAsync({
        lines: notFull.map((l) => ({ orderItemId: l.orderItemId, mode: "full" as const })),
        toast: `${notFull.length} ${notFull.length === 1 ? "line" : "lines"} ticked in full`,
      })
    }
    transition.mutate({ to: "ready_for_pickup", from: "picking" }, { onSuccess: () => onOpenChange(false) })
  }

  return (
    <DesignSheet
      open={open}
      onOpenChange={onOpenChange}
      wide
      title="Packed and ready"
      description={`Check everything is in this package. ${detail.deliveredBy === "courier" ? "You send it by courier" : "An Effy driver takes it"}.`}
      saveLabel="Mark ready"
      saving={transition.isPending || picks.isPending}
      canSave={detail.status === "picking"}
      onSave={() => void save().catch(() => undefined)}
    >
      <div className="grid">
        <div className="border-b pb-2 text-xs font-medium text-muted-foreground">In this package</div>
        {detail.lines.map((l) => (
          <div key={l.orderItemId} className="flex min-h-14 items-center justify-between gap-3 border-b py-3 text-sm">
            <div className="grid min-w-0 flex-1 gap-1">
              <div className="font-medium">
                {l.name}
                {l.variantLabel ? ` · ${l.variantLabel}` : ""}
              </div>
              <div className="font-mono text-sm text-muted-foreground">{lineCodes(l.variantCode, l.sku)}</div>
            </div>
            <div className="whitespace-nowrap tabular-nums">
              ×{l.orderedQuantity}
            </div>
          </div>
        ))}
      </div>
      {notFull.length > 0 ? (
        <Alert variant="muted">
          <AlertDescription className="text-foreground">
            {notFull.length} {notFull.length === 1 ? "line isn't" : "lines aren't"} ticked in full yet. Marking it ready
            ticks {notFull.length === 1 ? "it" : "them"}: everything goes in the package. If something can&apos;t be had,
            use Can&apos;t supply instead.
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-1">
        <div className="text-sm font-medium">The customer is told</div>
        <div className="text-sm text-muted-foreground">They get a notification as soon as it&apos;s ready.</div>
      </div>
    </DesignSheet>
  )
}
