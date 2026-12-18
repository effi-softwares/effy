"use client"

import { useId } from "react"

import { formatDeliveryDay } from "@effy/shared-types"

/**
 * "Choose another day" (133 US2): the days this order can be delivered, as a small calendar inside the delivery step -
 * only the days the quote offers (`choosableDays`), never a closed or full one. One radio group; the chosen day is
 * checked. Inline, not an overlay: it belongs to the step, and nothing else on the page moves.
 */
export function DayChooser({
  days,
  chosen,
  onChoose,
  disabled = false,
}: {
  days: readonly string[]
  chosen: string
  onChoose: (day: string) => void
  disabled?: boolean
}) {
  const group = useId()
  return (
    <fieldset className="mt-4" data-testid="day-chooser">
      <legend className="sr-only">Delivery day</legend>
      <div role="radiogroup" aria-label="Delivery day" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {days.map((day) => {
          const selected = day === chosen
          return (
            <label
              key={day}
              className={
                "flex min-h-12 cursor-pointer items-center justify-center rounded-md border px-3 text-sm font-medium shadow-xs " +
                (selected ? "border-primary bg-primary-muted text-primary" : "hover:bg-muted")
              }
            >
              <input
                type="radio"
                name={group}
                value={day}
                checked={selected}
                disabled={disabled}
                onChange={() => onChoose(day)}
                className="sr-only"
              />
              {formatDeliveryDay(day)}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
