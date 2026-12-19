// 135 (C-23): Settings › Delivery › Routing - drivers' quarters (every driver's first route of the day starts there; a run
// won't plan without them) and the values the route engine plans with. The next run uses what is saved.
import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { MapPinOff } from "lucide-react"

import { ROUTING_RANGES, validateRoutingSettings, type RoutingNumberField, type RoutingSettingsDTO } from "@effy/shared-types"
import { Input, toast } from "@effy/design-system/ui"
import { ErrorState } from "@effy/web-kit/console"
import {
  Banner, Bone, Loading, PageHeader, SettingsList, SettingsPage, SettingsReadOnly, SettingsRow, SettingsSaveBar, SettingsSection,
  useSettingsDraft,
} from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

import { useSessionRoles } from "@/features/auth/useSessionRoles"
import { UnitInput } from "@/features/settings/fields"

import { canManageDelivery } from "./access"
import { deliveryMutationError } from "./errorText"
import { routingQuery, usePutRouting } from "./queries"

const HEAD = (
  <PageHeader
    title="Routing"
    description="Where drivers start, and the values each run plans routes with - so no two drivers go the same way."
  />
)

const SECTION = {
  quarters: {
    title: "Drivers' quarters",
    description: "Where every driver's first route of the day starts. A run doesn't plan until it is set.",
  },
  routes: {
    title: "Routes",
    description: "How routes are sized and timed. A later route starts from the driver's location while it is fresh, else their last stop.",
  },
  alerts: { title: "Alerts", description: "When the operator is told that too many orders missed their day." },
} as const

const UNIT: Record<RoutingNumberField, string> = {
  maxStopsPerRoute: "drops",
  averageSpeedKmh: "km/h",
  minutesPerPickup: "min",
  minutesPerDrop: "min",
  roadFactor: "×",
  balanceWeight: "",
  exceptionsAlertThreshold: "orders",
  locationFreshMinutes: "min",
}
const ROUTE_FIELDS: RoutingNumberField[] = [
  "maxStopsPerRoute", "averageSpeedKmh", "minutesPerPickup", "minutesPerDrop", "roadFactor", "balanceWeight", "locationFreshMinutes",
]

export function RoutingScreen() {
  const canManage = canManageDelivery(useSessionRoles())
  const q = useQuery(routingQuery())
  useTourPage("routing", { status: tourStatus(q) })
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />
  return (
    <>
      {HEAD}
      {q.isPending ? <RoutingSkeleton /> : <RoutingForm value={q.data} canManage={canManage} />}
    </>
  )
}

type Draft = Record<RoutingNumberField, string> & { address: string; lat: string; lng: string }

const draftOf = (v: RoutingSettingsDTO): Draft => ({
  address: v.quarters?.address ?? "",
  lat: v.quarters ? String(v.quarters.lat) : "",
  lng: v.quarters ? String(v.quarters.lng) : "",
  ...(Object.fromEntries((Object.keys(ROUTING_RANGES) as RoutingNumberField[]).map((k) => [k, String(v[k])])) as Record<RoutingNumberField, string>),
})

function RoutingForm({ value, canManage }: { value: RoutingSettingsDTO; canManage: boolean }) {
  const save = usePutRouting()
  const form = useSettingsDraft<Draft>(draftOf(value))
  const d = form.value!
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)

  function bodyOf(): RoutingSettingsDTO {
    const blank = d.lat.trim() === "" && d.lng.trim() === ""
    return {
      quarters: blank ? null : { address: d.address.trim() || null, lat: Number(d.lat), lng: Number(d.lng) },
      ...(Object.fromEntries((Object.keys(ROUTING_RANGES) as RoutingNumberField[]).map((k) => [k, d[k].trim() === "" ? Number.NaN : Number(d[k])])) as Record<RoutingNumberField, number>),
    }
  }

  async function submit() {
    setError(null)
    const body = bodyOf()
    // The service checks the same rules (validateRoutingSettings, one definition); its words are the form's.
    const named = Object.fromEntries(validateRoutingSettings(body).map((e) => [e.field, e.message]))
    setErrors(named)
    if (Object.keys(named).length > 0) return
    try {
      await save.mutateAsync(body)
      form.discard()
      toast.success("Saved. The next run plans with these.")
    } catch (err) {
      setError(deliveryMutationError(err))
    }
  }

  const row = (k: RoutingNumberField) => {
    const r = ROUTING_RANGES[k]
    return (
      <SettingsRow key={k} htmlFor={`routing-${k}`} label={r.label} hint={`${r.help} ${r.min}-${r.max}.`} error={errors[k]}>
        <UnitInput id={`routing-${k}`} unit={UNIT[k]} value={d[k]} disabled={!canManage} invalid={Boolean(errors[k])} inputMode="decimal" onChange={(e) => form.set(k, e.target.value)} />
      </SettingsRow>
    )
  }

  return (
    <SettingsPage>
      {canManage ? null : <SettingsReadOnly>Only an administrator or manager can change routing.</SettingsReadOnly>}
      {value.quarters ? null : (
        <Banner tone="problem" icon={MapPinOff} title="Drivers' quarters are not set">Runs won't plan until they are. Enter where drivers start the day.</Banner>
      )}
      <SettingsSection tour="routing.quarters" {...SECTION.quarters}>
        <SettingsList>
          <SettingsRow htmlFor="routing-address" label="Name or address" hint="For people; routes use the point below." error={errors["quarters.address"]}>
            <Input id="routing-address" className="w-80" value={d.address} disabled={!canManage} maxLength={200} onChange={(e) => form.set("address", e.target.value)} />
          </SettingsRow>
          <SettingsRow htmlFor="routing-lat" label="Latitude and longitude" hint="A place in Australia, from a map." error={errors.quarters}>
            <span className="flex gap-2">
              <Input id="routing-lat" aria-label="Latitude" inputMode="decimal" className="w-36 tabular-nums" value={d.lat} disabled={!canManage} placeholder="-37.8260" onChange={(e) => form.set("lat", e.target.value)} />
              <Input aria-label="Longitude" inputMode="decimal" className="w-36 tabular-nums" value={d.lng} disabled={!canManage} placeholder="144.9250" onChange={(e) => form.set("lng", e.target.value)} />
            </span>
          </SettingsRow>
        </SettingsList>
      </SettingsSection>
      <SettingsSection tour="routing.routes" {...SECTION.routes}>
        <SettingsList>{ROUTE_FIELDS.map(row)}</SettingsList>
      </SettingsSection>
      <SettingsSection tour="routing.alerts" {...SECTION.alerts}>
        <SettingsList>{row("exceptionsAlertThreshold")}</SettingsList>
      </SettingsSection>
      {canManage ? (
        <SettingsSaveBar dirty={form.dirty} saving={save.isPending} message={error} onSave={() => void submit()} onDiscard={form.discard} />
      ) : null}
    </SettingsPage>
  )
}

function RoutingSkeleton() {
  const row = (label: string) => (
    <SettingsRow key={label} label={label}>
      <Bone kind="control" className="w-24" />
    </SettingsRow>
  )
  return (
    <Loading label="Loading routing">
      <SettingsPage>
        <SettingsSection {...SECTION.quarters}>
          <SettingsList>{["Name or address", "Latitude and longitude"].map(row)}</SettingsList>
        </SettingsSection>
        <SettingsSection {...SECTION.routes}>
          <SettingsList>{ROUTE_FIELDS.map((k) => row(ROUTING_RANGES[k].label))}</SettingsList>
        </SettingsSection>
        <SettingsSection {...SECTION.alerts}>
          <SettingsList>{row(ROUTING_RANGES.exceptionsAlertThreshold.label)}</SettingsList>
        </SettingsSection>
      </SettingsPage>
    </Loading>
  )
}
