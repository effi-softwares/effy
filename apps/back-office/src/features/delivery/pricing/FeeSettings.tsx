import { useState } from "react"

import { useQuery } from "@tanstack/react-query"

import type { DeliverySettingsDTO } from "@effy/shared-types"
import { Input, Switch, toast } from "@effy/design-system/ui"
import { ErrorState } from "@effy/web-kit/console"
import {
  Bone,
  Loading,
  SettingsList,
  SettingsRow,
  SettingsSaveBar,
  SettingsSection,
  useSettingsDraft,
} from "@effy/web-kit/patterns"

import { settingsInput } from "../days-input"
import { deliveryMutationError, fieldErrors } from "../errorText"
import { settingsQuery, usePutSettings } from "../queries"

const SECTION = {
  courier: {
    title: "Courier delivery",
    description:
      "Addresses not on Effy's list are delivered by courier while this is on and a courier plan is in force. Customers are told the estimate, never a day.",
  },
  point: {
    title: "Pricing point",
    description:
      "Where distances for the fee are measured from. Moving it recalculates every worked-out distance on the list and flags the ones entered by hand.",
  },
  cost: {
    title: "Cost model",
    description: "What a drop costs Effy, shown beside the simulator's fee. Never a customer's charge.",
  },
} as const

type Draft = {
  courierOffered: boolean
  courierEstimate: string
  latitude: string
  longitude: string
  driverPerHour: string
  vanPerHour: string
  dropsPerHour: string
}

/** The settings half of Settings › Delivery fees: one save for the courier switch, the pricing point and the cost model. */
export function FeeSettings({ canManage }: { canManage: boolean }) {
  const settings = useQuery(settingsQuery())
  if (settings.isError) return <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
  if (settings.isPending) return <FeeSettingsSkeleton />
  return <FeeSettingsForm value={settings.data} canManage={canManage} />
}

function FeeSettingsForm({ value, canManage }: { value: DeliverySettingsDTO; canManage: boolean }) {
  const save = usePutSettings()
  const form = useSettingsDraft<Draft>({
    courierOffered: value.courierOffered,
    courierEstimate: value.courierEstimate,
    latitude: value.pricingPoint.latitude,
    longitude: value.pricingPoint.longitude,
    driverPerHour: value.costModel.driverPerHour,
    vanPerHour: value.costModel.vanPerHour,
    dropsPerHour: value.costModel.dropsPerHour,
  })
  const d = form.value!
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setErrors({})
    setError(null)
    try {
      const saved = await save.mutateAsync({
        ...settingsInput(value),
        courierOffered: d.courierOffered,
        courierEstimate: d.courierEstimate.trim(),
        pricingPoint: { latitude: d.latitude.trim(), longitude: d.longitude.trim() },
        costModel: { driverPerHour: d.driverPerHour.trim(), vanPerHour: d.vanPerHour.trim(), dropsPerHour: d.dropsPerHour.trim() },
      })
      form.discard()
      const moved = saved.distances
      toast.success(
        moved
          ? `Saved. ${moved.recomputed} worked-out ${moved.recomputed === 1 ? "distance" : "distances"} recalculated; ${moved.manualFlagged} entered by hand flagged for review.`
          : "Saved. The next checkout uses these.",
      )
    } catch (err) {
      const named = fieldErrors(err)
      setErrors(named)
      if (Object.keys(named).length === 0) setError(deliveryMutationError(err))
    }
  }

  const text = (id: keyof Draft, label: string, hint: string, field: string, className = "w-32") => (
    <SettingsRow htmlFor={`fees-${id}`} label={label} hint={hint} error={errors[field]}>
      <Input
        id={`fees-${id}`}
        inputMode="decimal"
        className={className}
        value={d[id] as string}
        disabled={!canManage}
        aria-invalid={errors[field] ? true : undefined}
        onChange={(e) => form.set(id, e.target.value as never)}
      />
    </SettingsRow>
  )

  return (
    <div className="flex flex-col gap-8">
      <SettingsSection tour="pricing.courier-settings" {...SECTION.courier}>
        <SettingsList>
          <SettingsRow htmlFor="fees-courierOffered" label="Courier delivery" hint="Off: addresses not on the list are refused.">
            <Switch
              id="fees-courierOffered"
              checked={d.courierOffered}
              disabled={!canManage}
              onCheckedChange={(on) => form.set("courierOffered", on)}
            />
          </SettingsRow>
          <SettingsRow
            htmlFor="fees-courierEstimate"
            label="What customers are told"
            hint="Shown as “Courier delivery - …” at checkout, on the order and the receipt."
            error={errors.courierEstimate}
          >
            <Input
              id="fees-courierEstimate"
              className="w-72 max-sm:w-full"
              maxLength={80}
              placeholder="usually 3-5 business days"
              value={d.courierEstimate}
              disabled={!canManage}
              aria-invalid={errors.courierEstimate ? true : undefined}
              onChange={(e) => form.set("courierEstimate", e.target.value)}
            />
          </SettingsRow>
        </SettingsList>
      </SettingsSection>

      <SettingsSection tour="pricing.point" {...SECTION.point}>
        <SettingsList>
          {text("latitude", "Latitude", "Like -37.8136.", "pricingPoint.latitude")}
          {text("longitude", "Longitude", "Like 144.9631.", "pricingPoint.longitude")}
        </SettingsList>
      </SettingsSection>

      <SettingsSection tour="pricing.cost" {...SECTION.cost}>
        <SettingsList>
          {text("driverPerHour", "Driver per hour ($)", "Wages and on-costs.", "costModel.driverPerHour")}
          {text("vanPerHour", "Van per hour ($)", "Lease, fuel and running costs.", "costModel.vanPerHour")}
          {text("dropsPerHour", "Drops per hour", "Deliveries a driver makes in an hour.", "costModel.dropsPerHour")}
          <SettingsRow label="Cost per drop" hint="(Driver + van) ÷ drops per hour, as saved.">
            <span className="tabular-nums">${value.costPerDrop}</span>
          </SettingsRow>
        </SettingsList>
      </SettingsSection>

      {canManage ? (
        <SettingsSaveBar
          dirty={form.dirty}
          saving={save.isPending}
          canSave={d.courierEstimate.trim() !== ""}
          message={error}
          onSave={() => void submit()}
          onDiscard={() => {
            form.discard()
            setErrors({})
            setError(null)
          }}
        />
      ) : null}
    </div>
  )
}

function FeeSettingsSkeleton() {
  const row = (label: string) => (
    <SettingsRow label={label}>
      <Bone kind="control" className="w-24" />
    </SettingsRow>
  )
  return (
    <Loading label="Loading the delivery fee settings">
      <div className="flex flex-col gap-8">
        <SettingsSection {...SECTION.courier}>
          <SettingsList>
            {row("Courier delivery")}
            {row("What customers are told")}
          </SettingsList>
        </SettingsSection>
        <SettingsSection {...SECTION.point}>
          <SettingsList>
            {row("Latitude")}
            {row("Longitude")}
          </SettingsList>
        </SettingsSection>
        <SettingsSection {...SECTION.cost}>
          <SettingsList>
            {row("Driver per hour ($)")}
            {row("Van per hour ($)")}
            {row("Drops per hour")}
            {row("Cost per drop")}
          </SettingsList>
        </SettingsSection>
      </div>
    </Loading>
  )
}
