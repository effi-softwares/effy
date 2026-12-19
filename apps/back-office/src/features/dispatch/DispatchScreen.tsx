// 135 (C-21): Dispatch - the day's runs, each with its routes (rows, never cards) and what waits, and the drivers on
// duty without a route. Re-plan a run or Plan now (admin/manager). Re-read live on `dispatch`.
import { useQuery } from "@tanstack/react-query"
import { Link, useNavigate, useSearch } from "@tanstack/react-router"
import { CalendarDays, Clock, MapPinOff, Users } from "lucide-react"

import { Button, Input, Label, toast } from "@effy/design-system/ui"
import { ErrorState } from "@effy/web-kit/console"
import { StaticTable, type EffyColumnDef } from "@effy/web-kit/data-table"
import { Callout, PageHeader, Panel, StatusWord, type StatusTone } from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"
import {
  DRIVER_WITHOUT_ROUTE_WORDS,
  LOCATION_NOT_SHARED,
  melbourneDate,
  ROUTE_STATUS_WORDS,
  runStateWords,
  START_WORDS,
  waitingWords,
  type DriverWithoutRouteDTO,
  type RouteStatus,
  type RouteSummaryDTO,
  type RunDTO,
  type RunWaitingDTO,
} from "@effy/shared-types"

import { useSessionRoles } from "@/features/auth/useSessionRoles"
import { track } from "@/lib/telemetry"

import { runsDayQuery, useReplanRun } from "./api"
import { DispatchSkeleton } from "./skeletons"
import { dispatchError, minutesWords, timeOf } from "./words"

const canChange = (roles: readonly string[]) => roles.includes("admin") || roles.includes("manager")

export const routeTone = (s: RouteStatus): StatusTone =>
  s === "started" ? "moving" : s === "finished" ? "done" : s === "ended" ? "problem" : "waiting"

const runTone = (r: RunDTO): StatusTone => (r.status === "planned" ? (r.late ? "waiting" : "done") : r.status === "could_not_plan" ? "problem" : "muted")

const routeColumns: EffyColumnDef<RouteSummaryDTO>[] = [
  { id: "route", header: "Route", cell: ({ row }) => (
      <Link
        to="/dispatch/routes/$routeId"
        params={{ routeId: row.original.routeId }}
        className="font-medium hover:underline"
        onClick={(e) => e.stopPropagation()}
      >
        Route {row.original.number}
      </Link>
    ),
    meta: { label: "Route", identifying: true, phone: "primary" } },
  { id: "driver", header: "Driver", cell: ({ row }) => row.original.driver.name, meta: { label: "Driver" } },
  {
    id: "van",
    header: "Van",
    cell: ({ row }) => <span className="font-mono">{row.original.van.registration}</span>,
    meta: { label: "Van", priority: 2 },
  },
  {
    id: "start",
    header: "Starts",
    cell: ({ row }) => (row.original.startKind === "last_stop" ? <span className="text-foreground">{LOCATION_NOT_SHARED}</span> : START_WORDS[row.original.startKind]),
    meta: { label: "Starts", priority: 2 },
  },
  {
    id: "drops",
    header: "Drops",
    cell: ({ row }) => {
      const r = row.original
      return (
        <span className="tabular-nums">
          {r.done}/{r.drops}
          {r.failed > 0 ? <span className="text-destructive"> · {r.failed} failed</span> : null}
        </span>
      )
    },
    meta: { label: "Drops" },
  },
  {
    id: "length",
    header: "Length",
    cell: ({ row }) => <span className="tabular-nums">{row.original.lengthKm.toFixed(1)} km · {minutesWords(row.original.minutes)}</span>,
    meta: { label: "Length", priority: 2 },
  },
  {
    id: "load",
    header: "Load",
    cell: ({ row }) => <span className="tabular-nums">{row.original.kg} of {row.original.van.payloadKg} kg</span>,
    meta: { label: "Load", priority: 3 },
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => <StatusWord tone={routeTone(row.original.status)}>{ROUTE_STATUS_WORDS[row.original.status]}</StatusWord>,
    meta: { label: "Status", phone: "badge" },
  },
]

const waitingColumns: EffyColumnDef<RunWaitingDTO>[] = [
  { id: "order", header: "Order", cell: ({ row }) => <span className="font-mono">{row.original.orderNumber}</span>, meta: { label: "Order", identifying: true, phone: "primary" } },
  { id: "postcode", header: "Postcode", cell: ({ row }) => row.original.postcode, meta: { label: "Postcode" } },
  { id: "why", header: "Why it waits", cell: ({ row }) => waitingWords(row.original.reason, row.original.stillPacking), meta: { label: "Why it waits" } },
]

const driverColumns: EffyColumnDef<DriverWithoutRouteDTO>[] = [
  { id: "name", header: "Driver", cell: ({ row }) => row.original.name, meta: { label: "Driver", identifying: true, phone: "primary" } },
  { id: "why", header: "Why", cell: ({ row }) => DRIVER_WITHOUT_ROUTE_WORDS[row.original.why], meta: { label: "Why" } },
  {
    id: "location",
    header: "Location",
    cell: ({ row }) =>
      row.original.locationShared ? (
        <span className="text-muted-foreground">Shared</span>
      ) : (
        <span className="inline-flex items-center gap-1">
          <MapPinOff aria-hidden="true" className="size-4" />
          {LOCATION_NOT_SHARED}
        </span>
      ),
    meta: { label: "Location" },
  },
]

function RunSection({ run, canReplan, onOpen }: { run: RunDTO; canReplan: boolean; onOpen: (routeId: string) => void }) {
  const replan = useReplanRun()
  const words = runStateWords(run.status, timeOf(run.plannedAt), run.late, run.reason)
  const action =
    canReplan && run.runId && run.status !== "scheduled" ? (
      <Button
        variant="outline"
        size="sm"
        disabled={replan.isPending}
        onClick={() =>
          replan.mutate(run.runId!, {
            onSuccess: () => {
              track({ name: "run_replanned", planNow: run.status === "could_not_plan" })
              toast.success(run.status === "could_not_plan" ? "Planned. Drivers have been told." : "Re-planned. Drivers whose routes changed have been told.")
            },
            onError: (e) => toast.error(dispatchError(e)),
          })
        }
      >
        {run.status === "could_not_plan" ? "Plan now" : "Re-plan run"}
      </Button>
    ) : undefined
  return (
    <Panel
      tour="dispatch.run"
      title={
        <span className="flex flex-wrap items-center gap-2">
          <Clock aria-hidden="true" className="size-4" />
          Run {run.runTime}
          {run.isLast ? <span className="text-sm font-normal text-muted-foreground">· the day's last run</span> : null}
          <StatusWord tone={runTone(run)}>{words}</StatusWord>
        </span>
      }
      actions={action}
      flush
    >
      <div data-tour="dispatch.routes">
        <StaticTable
          framed={false}
          label={`Routes of the ${run.runTime} run`}
          columns={routeColumns}
          rows={run.routes}
          getRowId={(r) => r.routeId}
          onRowClick={(r) => onOpen(r.routeId)}
          empty={run.status === "scheduled" ? "Routes appear here when the run is planned." : "No routes in this run."}
        />
      </div>
      {run.waiting.length > 0 ? (
        <div data-tour="dispatch.waiting" className="border-t border-border">
          <h3 className="px-4 pt-3 text-sm font-medium">Waiting ({run.waiting.length})</h3>
          <StaticTable framed={false} label={`Orders waiting after the ${run.runTime} run`} columns={waitingColumns} rows={run.waiting} getRowId={(w) => w.orderId} />
        </div>
      ) : null}
    </Panel>
  )
}

export function DispatchScreen() {
  const search = useSearch({ strict: false }) as { date?: string }
  const navigate = useNavigate()
  const today = melbourneDate(new Date())
  const date = search.date ?? today
  const query = useQuery(runsDayQuery(date))
  const roles = useSessionRoles()
  useTourPage("dispatch", { status: tourStatus(query) })

  const header = (
    <PageHeader
      title="Dispatch"
      description="Each run's routes - one driver, one slice of the city - and the orders still waiting."
      actions={
        <div data-tour="dispatch.day" className="flex items-center gap-2">
          <Label htmlFor="dispatch-day" className="sr-only">Day</Label>
          <CalendarDays aria-hidden="true" className="size-4 text-muted-foreground" />
          <Input
            id="dispatch-day"
            type="date"
            value={date}
            onChange={(e) => void navigate({ to: "/dispatch", search: { date: e.target.value || undefined } })}
            className="w-44"
          />
        </div>
      }
    />
  )

  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  if (!query.data) return <DispatchSkeleton />
  const day = query.data

  return (
    <>
      {header}
      {!day.isDeliveryDay ? (
        <Callout tone="info" title="No delivery this day">Effy doesn't deliver on this day, so there are no runs.</Callout>
      ) : null}
      <div className="space-y-6">
        {day.runs.map((run) => (
          <RunSection
            key={run.runTime}
            run={run}
            canReplan={canChange(roles) && date === today}
            onOpen={(routeId) => void navigate({ to: "/dispatch/routes/$routeId", params: { routeId } })}
          />
        ))}
        {date === today ? (
          <Panel tour="dispatch.drivers" title="Drivers without a route" icon={<Users aria-hidden="true" />} flush>
            <StaticTable
              framed={false}
              label="On-duty drivers without a route"
              columns={driverColumns}
              rows={day.driversWithoutRoute}
              getRowId={(d) => d.driverId}
              empty="Every driver on duty has a route."
            />
          </Panel>
        ) : null}
      </div>
    </>
  )
}

