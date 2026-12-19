// 135 (C-21): one route - its driver, van, where it starts, every stop with its state and times, a drop's proof; move a
// drop or end the route (admin/manager). Its story is the activity drawer (104).
import { useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { Camera, MapPin, Route as RouteIcon, Snowflake, Truck, UserRound } from "lucide-react"

import { Button, toast } from "@effy/design-system/ui"
import { ActivityButton, ActivityLogDrawer } from "@effy/web-kit/activity-log"
import { ErrorState, useHeaderDetail } from "@effy/web-kit/console"
import { StaticTable, type EffyColumnDef } from "@effy/web-kit/data-table"
import { PageHeader, Panel, StatusWord, type StatusTone } from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"
import {
  LOCATION_NOT_SHARED,
  ROUTE_STATUS_WORDS,
  START_WORDS,
  STOP_REMOVED_WORDS,
  STOP_STATUS_WORDS,
  type RouteStopDetailDTO,
  type RouteStopStatus,
} from "@effy/shared-types"

import { useSessionRoles } from "@/features/auth/useSessionRoles"
import { api } from "@/lib/api"

import { dispatchKeys, fetchStopProof, routeQuery, runsDayQuery } from "./api"
import { routeTone } from "./DispatchScreen"
import { EndRouteDialog } from "./EndRouteDialog"
import { MoveDropDialog } from "./MoveDropDialog"
import { RouteSkeleton } from "./skeletons"
import { minutesWords, timeOf } from "./words"

const FAIL_WORDS: Record<string, string> = {
  nobody_home: "Nobody home", wrong_address: "Wrong address", customer_refused: "Customer refused", access_blocked: "Access blocked", other: "Other",
}
const stopTone = (s: RouteStopStatus): StatusTone =>
  s === "done" ? "done" : s === "failed" ? "problem" : s === "arrived" ? "moving" : s === "removed" ? "quiet" : "waiting"
const KIND_WORDS = { pickup: "Pick up", drop: "Drop", return: "Return" } as const

export function RouteDetailScreen({ routeId }: { routeId: string }) {
  const query = useQuery(routeQuery(routeId))
  const roles = useSessionRoles()
  const canChange = roles.includes("admin") || roles.includes("manager")
  useTourPage("route", { status: tourStatus(query) })
  useHeaderDetail(query.data ? `Route ${query.data.number}` : null)
  const r = query.data
  const day = useQuery({ ...runsDayQuery(r?.runDate ?? ""), enabled: Boolean(r?.runId) })
  const [moving, setMoving] = useState<RouteStopDetailDTO | null>(null)

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  if (!r) return <RouteSkeleton />
  const others = day.data?.runs.find((x) => x.runId === r.runId)?.routes ?? []
  const live = r.status === "planned" || r.status === "started"

  const columns: EffyColumnDef<RouteStopDetailDTO>[] = [
    { id: "seq", header: "#", cell: ({ row }) => <span className="tabular-nums">{row.original.seq}</span>, meta: { label: "#" } },
    {
      id: "stop",
      header: "Stop",
      cell: ({ row }) => {
        const s = row.original
        return (
          <span className="min-w-0">
            <span className="font-medium">{KIND_WORDS[s.kind]}</span>{" "}
            {s.kind === "drop" ? `${s.orderNumber} · ${s.suburb ?? ""} ${s.postcode ?? ""}` : s.warehouseName}
            {s.removedReason ? <span className="block text-sm text-muted-foreground">{STOP_REMOVED_WORDS[s.removedReason]}</span> : null}
            {s.failureReason ? <span className="block text-sm text-destructive">{FAIL_WORDS[s.failureReason] ?? s.failureReason}</span> : null}
          </span>
        )
      },
      meta: { label: "Stop", identifying: true, phone: "primary" },
    },
    { id: "bags", header: "Bags", cell: ({ row }) => <span className="tabular-nums">{row.original.bags}</span>, meta: { label: "Bags", priority: 2 } },
    {
      id: "status",
      header: "Status",
      cell: ({ row }) => <StatusWord tone={stopTone(row.original.status)}>{STOP_STATUS_WORDS[row.original.status]}</StatusWord>,
      meta: { label: "Status", phone: "badge" },
    },
    {
      id: "times",
      header: "Times",
      cell: ({ row }) => {
        const s = row.original
        return <span className="tabular-nums text-muted-foreground">{[timeOf(s.arrivedAt), timeOf(s.finishedAt)].filter(Boolean).join(" → ") || "-"}</span>
      },
      meta: { label: "Times", priority: 2 },
    },
    {
      id: "act",
      header: "",
      cell: ({ row }) => {
        const s = row.original
        if (s.kind === "drop" && s.proofAvailable) {
          return (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                void fetchStopProof(s.stopId).then(
                  (p) => (p.url ? window.open(p.url, "_blank", "noopener") : toast("No picture - the proof was a code or contactless.")),
                  () => toast.error("Couldn't open the proof. Try again in a moment."),
                )
              }
            >
              <Camera aria-hidden="true" />
              Proof
            </Button>
          )
        }
        if (canChange && r.status === "planned" && s.kind === "drop" && s.status === "pending") {
          return (
            <Button data-tour="route.move" variant="ghost" size="sm" onClick={() => setMoving(s)}>
              Move drop
            </Button>
          )
        }
        return null
      },
      meta: { label: "Actions" },
    },
  ]

  return (
    <>
      <PageHeader
        back={{ label: "Dispatch", link: { to: "/dispatch", search: { date: r.runDate } } }}
        title={
          <span className="flex flex-wrap items-center gap-3">
            Route {r.number}
            <StatusWord tone={routeTone(r.status)}>{ROUTE_STATUS_WORDS[r.status]}</StatusWord>
          </span>
        }
        meta={
          <>
            <span><UserRound aria-hidden="true" />{r.driver.name}</span>
            <span><Truck aria-hidden="true" />{r.van.registration} · {r.kg} of {r.van.payloadKg} kg</span>
            {r.chilled || r.frozen ? <span><Snowflake aria-hidden="true" />{[r.chilled && "Chilled", r.frozen && "Frozen"].filter(Boolean).join(" and ")}</span> : null}
            <span><RouteIcon aria-hidden="true" />{r.lengthKm.toFixed(1)} km · {minutesWords(r.minutes)} · {r.runTime ? `run ${r.runTime}` : "demo"}</span>
            <span><MapPin aria-hidden="true" />{r.startKind === "last_stop" ? LOCATION_NOT_SHARED : START_WORDS[r.startKind]}</span>
          </>
        }
        actions={
          <div className="flex items-center gap-2">
            {canChange && live ? <EndRouteDialog routeId={r.routeId} number={r.number} /> : null}
            <ActivityButton />
          </div>
        }
      />
      {r.endedReason ? <p className="text-sm text-muted-foreground">Ended: {r.endedReason}</p> : null}
      <Panel tour="route.stops" title="Stops" icon={<MapPin aria-hidden="true" />} flush>
        <StaticTable framed={false} label={`Stops of route ${r.number}`} columns={columns} rows={r.stops} getRowId={(s) => s.stopId} />
      </Panel>
      {moving ? (
        <MoveDropDialog
          stopId={moving.stopId}
          orderNumber={moving.orderNumber ?? ""}
          fromRouteId={r.routeId}
          others={others}
          open
          onOpenChange={(o) => !o && setMoving(null)}
        />
      ) : null}
      <ActivityLogDrawer
        app="back-office"
        log="bo-route"
        title="Route activity"
        description={`Route ${r.number} - planned, each stop, and dispatch's changes.`}
        api={api}
        path={`/fleet/v1/routes/${r.routeId}/activity`}
        queryKey={dispatchKeys.route(r.routeId)}
        fileName={`route-${r.number}-activity`}
      />
    </>
  )
}
