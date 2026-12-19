import { useQuery } from "@tanstack/react-query"
import { useState } from "react"

import { addDays, formatDeliveryDay, melbourneDate } from "@effy/shared-types"
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Label,
  RadioGroup,
  RadioGroupItem,
  Textarea,
  toast,
} from "@effy/design-system/ui"

import { dayChangeError } from "../errorText"
import { deliveryDayOptionsQuery, useChangeDeliveryDay } from "../queries"

/** How far ahead staff may move an order (the orders service refuses past it: `day_out_of_range`). */
export const STAFF_DAY_RANGE = 30

interface Props {
  orderId: string
  /** The day the page shows: sent back as `expectedDay`, so a day changed meanwhile is refused, not overwritten. */
  currentDay: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** For tests: "now". */
  now?: Date
  /** 135: Exceptions opens it with the first open day after today already chosen. */
  presetNext?: boolean
  /** After the day changed. */
  onChanged?: () => void
}

/**
 * 133 (FR-030): move a paid Effy order to another day. Only open days are offered - closed weekdays, closed dates and days
 * a warehouse in the order is closed or paused are left out by the server - and a full day can still be chosen: the daily
 * limit binds checkout, not staff. The customer is told "Your delivery day changed".
 */
export function ChangeDayDialog({ open, onOpenChange, ...props }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Change day</DialogTitle>
          <DialogDescription>
            Choose the day Effy delivers this order. The customer is told about the new day.
          </DialogDescription>
        </DialogHeader>
        {open ? <DayPicker {...props} onClose={() => onOpenChange(false)} /> : null}
      </DialogContent>
    </Dialog>
  )
}

function DayPicker({ orderId, currentDay, now, presetNext, onChanged, onClose }: Omit<Props, "open" | "onOpenChange"> & { onClose: () => void }) {
  const [from] = useState(() => melbourneDate(now ?? new Date()))
  const to = addDays(from, STAFF_DAY_RANGE)
  const options = useQuery(deliveryDayOptionsQuery(orderId, from, to))
  const change = useChangeDeliveryDay(orderId)
  const [selected, setSelected] = useState("")
  const [touched, setTouched] = useState(false)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)

  const days = (options.data?.days ?? []).filter((d) => d.open && d.day !== currentDay)
  const next = presetNext ? (days.find((d) => d.day > from)?.day ?? "") : ""
  if (next !== "" && selected === "" && !touched) setSelected(next)
  const canSave = selected !== "" && reason.trim() !== "" && !change.isPending

  async function save() {
    setError(null)
    try {
      await change.mutateAsync({ day: selected, reason: reason.trim(), expectedDay: currentDay })
      toast.success(`Delivery day changed to ${formatDeliveryDay(selected)}.`)
      onChanged?.()
      onClose()
    } catch (err) {
      setError(dayChangeError(err))
      await options.refetch()
    }
  }

  return (
    <>
      <p className="text-sm">
        Now: <span className="font-medium">{formatDeliveryDay(currentDay)}</span>
      </p>
      {options.isPending ? (
        <div className="grid gap-2" aria-hidden>
          <span className="ef-bone h-5 w-40" />
          <span className="ef-bone h-5 w-48" />
          <span className="ef-bone h-5 w-36" />
        </div>
      ) : options.isError ? (
        <p className="text-sm text-destructive" role="alert">
          {dayChangeError(options.error)}
        </p>
      ) : days.length === 0 ? (
        <p className="text-sm" role="alert">
          No other day is open in the next {STAFF_DAY_RANGE} days.
        </p>
      ) : (
        <div className="grid gap-4">
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">New day</legend>
            <RadioGroup
              value={selected}
              onValueChange={(v) => {
                setTouched(true)
                setSelected(v)
              }}
              aria-label="New day"
              className="grid max-h-64 gap-2 overflow-y-auto"
            >
              {days.map((d) => (
                <div key={d.day} className="flex items-center gap-2 text-sm">
                  <RadioGroupItem id={`day-${d.day}`} value={d.day} />
                  <Label htmlFor={`day-${d.day}`}>
                    {formatDeliveryDay(d.day)}
                    {d.full ? <span className="ml-2 text-muted-foreground">Over the daily limit</span> : null}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </fieldset>
          <div className="grid gap-2">
            <Label htmlFor="day-reason">Why (staff only - the customer never sees this)</Label>
            <Textarea id="day-reason" value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} />
          </div>
        </div>
      )}

      {error ? (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={!canSave} onClick={() => void save()}>
          Change day
        </Button>
      </DialogFooter>
    </>
  )
}
