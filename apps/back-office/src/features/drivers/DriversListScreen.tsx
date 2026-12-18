import { useQuery } from "@tanstack/react-query"
import { useSearch } from "@tanstack/react-router"
import { CircleAlert, UserX } from "lucide-react"

import { Avatar, AvatarFallback } from "@effy/design-system/ui"
import type { AdminDriverListItem } from "@effy/shared-types"
import {
  DataTable,
  ListPage,
  listQueryOptions,
  SearchBox,
  useListState,
  viewsQueryOptions,
  ViewSelect,
  type EffyColumnDef,
} from "@effy/web-kit/data-table"
import { DotWord, PageHeader, StatusWord } from "@effy/web-kit/patterns"
import { initialsOf } from "@/components/shell/identity"
import { useSessionRoles } from "@/features/auth/useSessionRoles"

import { CreateDriverDialog } from "./components/CreateDriverDialog"
import { DutyPanel } from "./components/DutyPanel"
import { canManageDrivers } from "./access"
import { BLOCKED_LABEL, DRIVER_LIST_VIEWS, driversList, STATUS_LABEL, type DriverListView } from "./model"
import { fetchDriverPage, fetchDriverViews } from "./repo"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

type View = DriverListView

const VIEW_LABEL: Record<View, string> = {
  employed: "All employed",
  active: "Active",
  suspended: "Suspended",
  offboarded: "Offboarded",
  everyone: "Everyone, incl. leavers",
}

const KEY = ["drivers"] as const

function blockedSummary(d: AdminDriverListItem): string | null {
  if (d.blockedReasons.length === 0) return null
  return d.blockedReasons.map((r) => BLOCKED_LABEL[r]).join(" · ")
}

const columns: EffyColumnDef<AdminDriverListItem>[] = [
  {
    id: "driver",
    header: "Driver",
    cell: ({ row }) => {
      const d = row.original
      const blocked = blockedSummary(d)
      return (
        <span className="flex items-center gap-3">
          <Avatar aria-hidden="true" className="rounded-lg max-md:hidden">
            <AvatarFallback className="rounded-lg">{initialsOf(d.name)}</AvatarFallback>
          </Avatar>
          <span className="min-w-0">
            <span className="flex items-center gap-2">
              {d.name}
              {/* 129: a store review driver - demo work only. */}
              {d.reviewAccount ? <StatusWord tone="info">Review account</StatusWord> : null}
            </span>
            {blocked ? (
              <span className="mt-0.5 flex items-center gap-1 text-sm font-medium text-foreground">
                <CircleAlert aria-hidden="true" className="size-3 shrink-0" />
                {blocked}
              </span>
            ) : null}
          </span>
        </span>
      )
    },
    meta: { label: "Driver", identifying: true, phone: "primary", sortKey: "name" },
  },
  {
    id: "email",
    header: "Work email",
    cell: ({ row }) => <span className="text-muted-foreground">{row.original.workEmail}</span>,
    meta: { label: "Work email", priority: 2 },
  },
  {
    id: "duty",
    header: "Duty",
    cell: ({ row }) =>
      row.original.dutyState === "on_duty" ? (
        <DotWord tone="busy">On duty</DotWord>
      ) : (
        <DotWord tone="off">Off duty</DotWord>
      ),
    meta: { label: "Duty", phone: "trail" },
  },
  {
    id: "employment",
    header: "Employment",
    cell: ({ row }) => {
      const s = row.original.status
      return (
        <StatusWord tone={s === "active" ? "done" : s === "suspended" ? "problem" : "quiet"}>
          {STATUS_LABEL[s]}
        </StatusWord>
      )
    },
    meta: { label: "Employment", priority: 2, phone: "badge" },
  },
]

export function DriversListScreen() {
  const canManage = canManageDrivers(useSessionRoles())
  const search = useSearch({ strict: false }) as Record<string, unknown>
  const state = useListState(driversList, search)
  const input = { key: KEY, list: driversList, view: state.view, fetch: fetchDriverPage }
  const query = useQuery(listQueryOptions(input))
  useTourPage("drivers", { status: tourStatus(query) })
  const views = useQuery(
    viewsQueryOptions({ key: KEY, list: driversList, view: state.view, except: ["view"], fetch: fetchDriverViews }),
  )
  const view: View = state.view.filters.view ?? "employed"

  const viewSelect = (
    <ViewSelect
      tour="drivers.views"
      label="Driver views"
      value={view}
      onChange={(v) => state.setFilter("view", v === "employed" ? undefined : v)}
      options={DRIVER_LIST_VIEWS.map((v) => ({ value: v, label: VIEW_LABEL[v], count: views.data?.views[v] }))}
    />
  )

  return (
    <ListPage
      header={
        <>
          <PageHeader
            title="Drivers"
            description="Effy's drivers, whether they can be given work, and who is on duty now."
            actions={canManage ? <CreateDriverDialog /> : undefined}
          />
          <DutyPanel />
        </>
      }
    >
      <DataTable
        app="back-office"
        label="Drivers"
        list={driversList}
        state={state}
        columns={columns}
        query={query}
        queryInput={input}
        viewFilters={["view"]}
        rowHref={(d) => ({ to: "/drivers/$driverId", params: { driverId: d.id } })}
        empty={{
          icon: UserX,
          title: "No drivers yet",
          description: "Add the first one to give them a sign-in for the driver app.",
        }}
        toolbar={
          <>
            {viewSelect}
            <SearchBox
              tour="drivers.search"
              label="Search drivers"
              placeholder="Search by name or work email…"
              value={state.draftQ}
              onChange={state.setQ}
            />
          </>
        }
      />
    </ListPage>
  )
}
