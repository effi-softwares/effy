"use client"

import { CalendarDays, Clock } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import {
  arrivesLine,
  countdownLine,
  DELIVERY_DAY_WORDS,
  DELIVERY_TYPE_WORDS,
  type EffyDaysDTO,
} from "@effy/shared-types"

import { chooseDay, type ChosenDay } from "@/lib/delivery-choice"
import { formatMoney } from "@/lib/money"

import { DayChooser } from "./DayChooser"

/** "Now", re-read each minute: the countdown is in whole minutes. */
function useMinute(initial?: Date): Date {
  const [now, setNow] = useState(() => initial ?? new Date())
  useEffect(() => {
    if (initial) return
    const id = window.setInterval(() => setNow(new Date()), 60_000)
    return () => window.clearInterval(id)
  }, [initial])
  return now
}

/**
 * The delivery step when Effy delivers (133 US1/US2): the day the order arrives - "Arrives today", "Arrives tomorrow" or
 * "Arrives Fri 19 Dec", on Effy's clock - with "Order within 1 h 20 m for today" while today's cut-off is ahead, and
 * "Choose another day" when the quote offers later days. The fee is the same whichever day. Every word is
 * `DELIVERY_DAY_WORDS`' (the app's twin is pinned to the same fixtures). When the countdown reaches zero the checkout
 * asks for a fresh quote (`onCutoffPassed`): the next day has moved.
 */
export function DeliveryDayStep({
  effy,
  chosen,
  onChoose,
  onCutoffPassed,
  chooseAgain = 0,
  currency,
  disabled = false,
  now: fixedNow,
}: {
  effy: EffyDaysDTO
  chosen: ChosenDay
  onChoose: (day: ChosenDay) => void
  onCutoffPassed: () => void
  /** Changes when a refused day sends the shopper back: the chooser opens on the fresh days. */
  chooseAgain?: number
  currency: string
  disabled?: boolean
  /** For tests: a fixed "now" (no timer runs). */
  now?: Date
}) {
  const now = useMinute(fixedNow)
  const [choosing, setChoosing] = useState(chosen.choice === "chosen")
  useEffect(() => {
    if (chooseAgain > 0) setChoosing(true)
  }, [chooseAgain])
  const countdown = chosen.date === effy.nextDay && effy.cutoffAt ? countdownLine(effy.cutoffAt, now) : null

  // The cut-off passing while the page is open: ask once for a fresh quote.
  const asked = useRef<string | null>(null)
  useEffect(() => {
    if (!effy.cutoffAt || asked.current === effy.cutoffAt) return
    if (now.getTime() >= new Date(effy.cutoffAt).getTime()) {
      asked.current = effy.cutoffAt
      onCutoffPassed()
    }
  }, [now, effy.cutoffAt, onCutoffPassed])

  const later = effy.choosableDays.length > 1
  return (
    <section aria-label="Delivery" data-testid="delivery-day-step">
      <h2 className="text-lg font-semibold">
        <span aria-hidden="true">2. </span>
        {DELIVERY_TYPE_WORDS.effy}
      </h2>
      <div className="mt-4 flex gap-3 rounded-md bg-primary-muted p-4">
        <CalendarDays aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-primary" />
        <div className="min-w-0">
          <p className="text-base font-semibold" data-testid="arrives-line">
            {arrivesLine(chosen.date, now)}
          </p>
          {countdown ? (
            <p className="mt-0.5 flex items-center gap-1.5 text-sm text-muted-foreground" data-testid="countdown">
              <Clock aria-hidden="true" className="size-3.5" />
              {countdown}
            </p>
          ) : null}
        </div>
      </div>
      {later ? (
        <>
          <button
            type="button"
            className="mt-3 min-h-11 text-sm font-medium text-primary underline underline-offset-4 disabled:opacity-50"
            aria-expanded={choosing}
            disabled={disabled}
            onClick={() => setChoosing((o) => !o)}
          >
            {DELIVERY_DAY_WORDS.chooseAnother}
          </button>
          {choosing ? (
            <DayChooser
              days={effy.choosableDays}
              chosen={chosen.date}
              disabled={disabled}
              onChoose={(day) => onChoose(chooseDay(effy, day))}
            />
          ) : null}
        </>
      ) : null}
      <p className="mt-4 flex items-center justify-between border-t pt-4 text-sm">
        <span className="text-muted-foreground">Delivery fee</span>
        <span className="font-medium tabular-nums">{formatMoney(effy.fee.totalAmount, currency)}</span>
      </p>
    </section>
  )
}
