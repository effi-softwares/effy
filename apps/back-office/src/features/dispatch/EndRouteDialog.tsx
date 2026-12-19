// 135 (FR-046): end a route - bags with the driver go back to their warehouse (not an attempt), the rest back to waiting.
import { useState } from "react"

import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle, Button, Label, Textarea, toast,
} from "@effy/design-system/ui"

import { track } from "@/lib/telemetry"

import { useEndRoute } from "./api"
import { dispatchError } from "./words"

export function EndRouteDialog({ routeId, number }: { routeId: string; number: number }) {
  const end = useEndRoute(routeId)
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const ok = reason.trim().length >= 1 && reason.trim().length <= 300

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <Button data-tour="route.end" variant="outline" onClick={() => setOpen(true)}>End route</Button>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>End route {number}?</AlertDialogTitle>
          <AlertDialogDescription>
            Bags the driver has go back to their warehouse and are tried again on the next delivery day - it isn't counted as an
            attempt. Drops not yet picked up go back to waiting. The driver is told.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-2">
          <Label htmlFor="end-reason">Why</Label>
          <Textarea id="end-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep the route</AlertDialogCancel>
          <AlertDialogAction
            disabled={!ok || end.isPending}
            onClick={(e) => {
              e.preventDefault()
              setError(null)
              end.mutate(
                { reason: reason.trim() },
                {
                  onSuccess: () => {
                    track({ name: "route_ended" })
                    toast.success(`Route ${number} ended. The driver has been told.`)
                    setOpen(false)
                  },
                  onError: (err) => setError(dispatchError(err)),
                },
              )
            }}
          >
            End route
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
