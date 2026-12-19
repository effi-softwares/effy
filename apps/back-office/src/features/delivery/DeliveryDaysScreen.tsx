import { useState } from "react"

import { useQuery } from "@tanstack/react-query"

import { formatDeliveryDay, type DeliverySettingsDTO } from "@effy/shared-types"
import { Button, DateField, Input, Label, Switch, Toggle, toast } from "@effy/design-system/ui"
import { ErrorState } from "@effy/web-kit/console"
import {
  Bone,
  Loading,
  PageHeader,
  SettingsList,
  SettingsPage,
  SettingsReadOnly,
  SettingsRow,
  SettingsSaveBar,
  SettingsSection,
  useSettingsDraft,
} from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

import { useSessionRoles } from "@/features/auth/useSessionRoles"
import { allWhole, toWhole, UnitInput } from "@/features/settings/fields"

import { canManageDelivery } from "./access"
import { settingsInput } from "./days-input"
import { deliveryMutationError, fieldErrors } from "./errorText"
import { settingsQuery, useAddClosedDate, usePutSettings, useRemoveClosedDate } from "./queries"

export const WEEKDAYS = [
  [1, "Mon"],
  [2, "Tue"],
  [3, "Wed"],
  [4, "Thu"],
  [5, "Fri"],
  [6, "Sat"],
  [7, "Sun"],
] as const

const HEAD = (
  <PageHeader
    title="Delivery days"
    description="When an order is delivered: the daily cut-off, how many orders a day can take, how far ahead a customer can choose, and the days Effy is closed."
  />
)

const SECTION = {
  day: {
    title: "The delivery day",
    description:
      "An order paid before the cut-off is delivered today; after it, on the next delivery day. A customer can choose a later day instead.",
  },
  closed: {
    title: "Closed days",
    description:
      "Days with no delivery. Closing a date saves at once; paid orders already on it keep their day until someone changes them.",
  },
  drivers: {
    title: "Drivers",
    description: "How many times a driver tries an address, and the daily vehicle check.",
  },
} as const

/** "13:00, 15:00" → ["13:00", "15:00"]: "9:30" reads as 09:30; anything else is left for the server to refuse. */
export function runTimesOf(text: string): string[] {
  return text
    .split(/[,\s]+/)
    .map((t) => t.trim())
    .filter(Boolean)
    .map((t) => (/^\d:\d{2}$/.test(t) ? `0${t}` : t))
}

/** Settings › Delivery › Delivery days. */
export function DeliveryDaysScreen() {
  const canManage = canManageDelivery(useSessionRoles())
  const settings = useQuery(settingsQuery())
  useTourPage("delivery-days", { status: tourStatus(settings) })

  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
  return (
    <>
      {HEAD}
      {settings.isPending ? <DaysSkeleton /> : <DaysForm value={settings.data} canManage={canManage} />}
    </>
  )
}

type Draft = {
  /** 135: the day's run times, "13:00, 15:00". */
  runs: string
  cutoff: string
  limit: string
  ahead: string
  attempts: string
  closed: number[]
  vehicleCheck: boolean
}

function DaysForm({ value, canManage }: { value: DeliverySettingsDTO; canManage: boolean }) {
  const save = usePutSettings()
  const form = useSettingsDraft<Draft>({
    runs: value.runTimes.join(", "),
    cutoff: value.cutoffTime,
    limit: String(value.dailyOrderLimit),
    ahead: String(value.daysAhead),
    attempts: String(value.attemptsLimit),
    closed: value.closedWeekdays,
    vehicleCheck: value.vehicleCheckRequired,
  })
  const d = form.value!
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  function toggle(day: number) {
    form.set(
      "closed",
      d.closed.includes(day) ? d.closed.filter((x) => x !== day) : [...d.closed, day].sort((a, b) => a - b),
    )
  }

  async function submit() {
    setErrors({})
    setError(null)
    try {
      await save.mutateAsync({
        ...settingsInput(value),
        runTimes: runTimesOf(d.runs),
        cutoffTime: d.cutoff,
        dailyOrderLimit: toWhole(d.limit),
        daysAhead: toWhole(d.ahead),
        attemptsLimit: toWhole(d.attempts),
        closedWeekdays: d.closed,
        vehicleCheckRequired: d.vehicleCheck,
      })
      form.discard()
      toast.success("Saved. The next checkout uses these.")
    } catch (err) {
      const named = fieldErrors(err)
      setErrors(named)
      if (Object.keys(named).length === 0) setError(deliveryMutationError(err))
    }
  }

  const ready =
    allWhole(d.limit, d.ahead, d.attempts) && /^\d{2}:\d{2}$/.test(d.cutoff) && d.closed.length < 7 && runTimesOf(d.runs).length > 0

  return (
    <SettingsPage>
      {canManage ? null : (
        <SettingsReadOnly>Only an administrator or manager can change delivery days.</SettingsReadOnly>
      )}
      <SettingsSection tour="days.day" {...SECTION.day}>
        <SettingsList>
          <SettingsRow
            htmlFor="days-cutoff"
            label="Daily cut-off"
            hint="On Effy's clock. Paid before it: delivered today."
            error={errors.cutoffTime}
          >
            <Input
              id="days-cutoff"
              type="time"
              className="w-32"
              value={d.cutoff}
              disabled={!canManage}
              aria-invalid={errors.cutoffTime ? true : undefined}
              onChange={(e) => form.set("cutoff", e.target.value)}
            />
          </SettingsRow>
          <SettingsRow
            tour="days.runs"
            htmlFor="days-runs"
            label="Run times"
            hint="When drivers leave with what is packed, on Effy's clock - each after the cut-off. Separate them with commas."
            error={errors.runTimes}
          >
            <Input
              id="days-runs"
              className="w-56"
              value={d.runs}
              disabled={!canManage}
              placeholder="13:00, 15:00"
              aria-invalid={errors.runTimes ? true : undefined}
              onChange={(e) => form.set("runs", e.target.value)}
            />
          </SettingsRow>
          <SettingsRow
            htmlFor="days-limit"
            label="Orders a day"
            hint="A day at this many Effy orders is full; checkout moves on to the next day. Courier orders don't count."
            error={errors.dailyOrderLimit}
          >
            <UnitInput
              id="days-limit"
              unit="orders"
              value={d.limit}
              disabled={!canManage}
              invalid={Boolean(errors.dailyOrderLimit)}
              onChange={(e) => form.set("limit", e.target.value)}
            />
          </SettingsRow>
          <SettingsRow
            htmlFor="days-ahead"
            label="Customers can choose up to"
            hint="Days after today. 0 offers only the next delivery day."
            error={errors.daysAhead}
          >
            <UnitInput
              id="days-ahead"
              unit="days ahead"
              value={d.ahead}
              disabled={!canManage}
              invalid={Boolean(errors.daysAhead)}
              onChange={(e) => form.set("ahead", e.target.value)}
            />
          </SettingsRow>
          <SettingsRow
            tour="days.weekdays"
            label="No delivery on"
            hint="Every week. At least one day must have delivery."
            error={errors.closedWeekdays}
          >
            <div role="group" aria-label="No delivery on" className="flex flex-wrap gap-1.5">
              {WEEKDAYS.map(([day, name]) => (
                <Toggle
                  key={day}
                  variant="outline"
                  size="sm"
                  className="w-12"
                  pressed={d.closed.includes(day)}
                  disabled={!canManage}
                  onPressedChange={() => toggle(day)}
                >
                  {name}
                </Toggle>
              ))}
            </div>
          </SettingsRow>
        </SettingsList>
      </SettingsSection>

      <ClosedDates value={value} canManage={canManage} />

      <SettingsSection tour="days.drivers" {...SECTION.drivers}>
        <SettingsList>
          <SettingsRow
            htmlFor="days-attempts"
            label="Delivery attempts"
            hint="Tries at an address before the order is marked could not deliver."
            error={errors.attemptsLimit}
          >
            <UnitInput
              id="days-attempts"
              unit="attempts"
              value={d.attempts}
              disabled={!canManage}
              invalid={Boolean(errors.attemptsLimit)}
              onChange={(e) => form.set("attempts", e.target.value)}
            />
          </SettingsRow>
          <SettingsRow
            htmlFor="days-vehicle-check"
            label="Vehicle check"
            hint="Drivers check their vehicle once a day before they are given work."
          >
            <Switch
              id="days-vehicle-check"
              checked={d.vehicleCheck}
              disabled={!canManage}
              onCheckedChange={(on) => form.set("vehicleCheck", on)}
            />
          </SettingsRow>
        </SettingsList>
      </SettingsSection>

      {canManage ? (
        <SettingsSaveBar
          dirty={form.dirty}
          saving={save.isPending}
          canSave={ready}
          message={error}
          onSave={() => void submit()}
          onDiscard={() => {
            form.discard()
            setErrors({})
            setError(null)
          }}
        />
      ) : null}
    </SettingsPage>
  )
}

function ClosedDates({ value, canManage }: { value: DeliverySettingsDTO; canManage: boolean }) {
  const add = useAddClosedDate()
  const remove = useRemoveClosedDate()
  const [day, setDay] = useState("")
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError(null)
    setNotice(null)
    try {
      const added = await add.mutateAsync({ day, note: note.trim() || null })
      setDay("")
      setNote("")
      if (added.paidOrders > 0) {
        setNotice(
          `${added.paidOrders} paid ${added.paidOrders === 1 ? "order is" : "orders are"} already on ${formatDeliveryDay(added.day)}. ` +
            "They keep that day; change each one from its order page.",
        )
      }
    } catch (err) {
      setError(fieldErrors(err).day ?? deliveryMutationError(err))
    }
  }

  return (
    <SettingsSection tour="days.closed" {...SECTION.closed}>
      <SettingsList>
        {value.closedDates.length === 0 ? (
          <SettingsRow label="No dates are closed" hint="Every delivery day ahead is open." />
        ) : (
          value.closedDates.map((c) => (
            <SettingsRow
              key={c.day}
              label={<span className="tabular-nums">{formatDeliveryDay(c.day)}</span>}
              hint={
                <>
                  {c.note ?? "No note"}
                  {c.paidOrders > 0 ? (
                    <span className="text-warning">
                      {" "}
                      · {c.paidOrders} paid {c.paidOrders === 1 ? "order" : "orders"}
                    </span>
                  ) : null}
                </>
              }
            >
              {canManage ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={remove.isPending}
                  onClick={() => void remove.mutateAsync(c.day)}
                >
                  Reopen
                </Button>
              ) : null}
            </SettingsRow>
          ))
        )}
      </SettingsList>

      {canManage ? (
        <form onSubmit={submit} className="flex flex-wrap items-end gap-3" noValidate>
          <div className="grid gap-2">
            <Label htmlFor="closed-day">Date</Label>
            <DateField id="closed-day" className="w-44" value={day} onChange={(v) => setDay(v)} />
          </div>
          <div className="grid min-w-48 flex-1 gap-2">
            <Label htmlFor="closed-note">Note (optional)</Label>
            <Input
              id="closed-note"
              placeholder="Public holiday"
              maxLength={200}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <Button type="submit" variant="outline" disabled={add.isPending || !day}>
            Close date
          </Button>
        </form>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-md border border-warning bg-warning-soft px-3 py-2 text-sm">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </SettingsSection>
  )
}

function DaysSkeleton() {
  const row = (label: string) => (
    <SettingsRow label={label}>
      <Bone kind="control" className="w-24" />
    </SettingsRow>
  )
  return (
    <Loading label="Loading delivery days">
      <SettingsPage>
        <SettingsSection {...SECTION.day}>
          <SettingsList>
            {row("Daily cut-off")}
            {row("Run times")}
            {row("Orders a day")}
            {row("Customers can choose up to")}
            {row("No delivery on")}
          </SettingsList>
        </SettingsSection>
        <SettingsSection {...SECTION.closed}>
          <SettingsList>{row("Closed dates")}</SettingsList>
        </SettingsSection>
        <SettingsSection {...SECTION.drivers}>
          <SettingsList>
            {row("Delivery attempts")}
            {row("Vehicle check")}
          </SettingsList>
        </SettingsSection>
      </SettingsPage>
    </Loading>
  )
}
