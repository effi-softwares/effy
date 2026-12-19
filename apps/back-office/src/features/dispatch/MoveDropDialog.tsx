// 135 (FR-043): move a drop to another route of the same run that has not started, or back to waiting.
import { useState } from "react"

import type { RouteSummaryDTO } from "@effy/shared-types"
import {
  Button, Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Label, Select, SelectContent,
  SelectItem, SelectTrigger, SelectValue, Textarea, toast,
} from "@effy/design-system/ui"

import { track } from "@/lib/telemetry"

import { useMoveDrop } from "./api"
import { dispatchError } from "./words"

const WAITING = "waiting"

export function MoveDropDialog({
  stopId,
  orderNumber,
  fromRouteId,
  others,
  open,
  onOpenChange,
}: {
  stopId: string
  orderNumber: string
  fromRouteId: string
  /** The run's other routes not yet started. */
  others: readonly RouteSummaryDTO[]
  open: boolean
  onOpenChange: (o: boolean) => void
}) {
  const move = useMoveDrop()
  const [to, setTo] = useState<string>(WAITING)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const targets = others.filter((r) => r.routeId !== fromRouteId && r.status === "planned")

  function submit() {
    setError(null)
    move.mutate(
      { stopId, toRouteId: to === WAITING ? null : to, reason: reason.trim() || null },
      {
        onSuccess: () => {
          track({ name: "dispatch_drop_moved", toWaiting: to === WAITING })
          toast.success(to === WAITING ? `${orderNumber} is back to waiting.` : `${orderNumber} moved. Both drivers have been told.`)
          onOpenChange(false)
        },
        onError: (e) => setError(dispatchError(e)),
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move drop {orderNumber}</DialogTitle>
          <DialogDescription>To another route of this run that hasn't started, or back to waiting for the next run.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="move-to">Move to</Label>
            <Select value={to} onValueChange={setTo}>
              <SelectTrigger id="move-to" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={WAITING}>Back to waiting</SelectItem>
                {targets.map((r) => (
                  <SelectItem key={r.routeId} value={r.routeId}>
                    Route {r.number} · {r.driver.name} · {r.drops} drops
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="move-reason">Reason (optional)</Label>
            <Textarea id="move-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          </div>
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button disabled={move.isPending} onClick={submit}>Move drop</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
