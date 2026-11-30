import { useState } from "react"

import { useQuery } from "@tanstack/react-query"
import { Link, useSearch } from "@tanstack/react-router"
import { Inbox, Pencil, Smartphone, Trash2 } from "lucide-react"

import { Button } from "@effy/design-system/ui"
import type { PhoneSessionRow } from "@effy/shared-types"
import { ActivityButton, ActivityLogDrawer } from "@effy/web-kit/activity-log"
import { ErrorState, useHeaderDetail } from "@effy/web-kit/console"
import { DataTable, listQueryOptions, SearchBox, useListState, type EffyColumnDef } from "@effy/web-kit/data-table"
import {
  Bone,
  DetailPageSkeleton,
  DetailRows,
  DetailRowsSkeleton,
  PageHeader,
  Panel,
  PanelSkeleton,
  StatusWord,
  TableSkeleton,
} from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

import { useSessionRoles } from "@/features/auth/useSessionRoles"
import { canManageDrivers } from "@/features/drivers/access"
import { api } from "@/lib/api"

import { RemovePhoneDialog, RenamePhoneDialog } from "./components/PhoneActions"
import { ago, dateTime, END_LABEL, METHOD_LABEL, phoneSessionsList, REMOVED_LABEL, when } from "./model"
import { phoneQuery, PHONES_ROOT } from "./queries"
import { activityPath, fetchSessionPage } from "./repo"

const dash = <span className="text-muted-foreground">-</span>

const columns: EffyColumnDef<PhoneSessionRow>[] = [
  {
    id: "driver",
    header: "Driver",
    cell: ({ row }) => (
      <Link to="/drivers/$driverId" params={{ driverId: row.original.driver.id }} className="link">
        {row.original.driver.name}
      </Link>
    ),
    meta: { label: "Driver", identifying: true, phone: "primary" },
  },
  {
    id: "started",
    header: "Started",
    cell: ({ row }) => when(row.original.startedAt),
    meta: { label: "Started", sortKey: "started" },
  },
  {
    id: "ended",
    header: "Ended",
    cell: ({ row }) =>
      row.original.endedAt ? when(row.original.endedAt) : <StatusWord tone="moving">Signed in now</StatusWord>,
    meta: { label: "Ended", phone: "badge" },
  },
  {
    id: "method",
    header: "How",
    cell: ({ row }) => METHOD_LABEL[row.original.method],
    meta: { label: "How", priority: 2 },
  },
  {
    id: "reason",
    header: "Why it ended",
    cell: ({ row }) => (row.original.endReason ? END_LABEL[row.original.endReason] : dash),
    meta: { label: "Why it ended" },
  },
]

export function PhoneRecordScreen({ phoneId }: { phoneId: string }) {
  const canManage = canManageDrivers(useSessionRoles())
  const [dialog, setDialog] = useState<"rename" | "remove" | null>(null)
  const { data, error, isPending, isError, refetch } = useQuery(phoneQuery(phoneId))
  useTourPage("phone", { status: tourStatus({ isSuccess: !isPending && !isError, isError }) })
  useHeaderDetail(data?.name ?? null)

  const search = useSearch({ strict: false }) as Record<string, unknown>
  const state = useListState(phoneSessionsList, search)
  const input = {
    key: [...PHONES_ROOT, "sessions", phoneId],
    list: phoneSessionsList,
    view: state.view,
    fetch: fetchSessionPage(phoneId),
  }
  const sessions = useQuery(listQueryOptions(input))

  if (isError) return <ErrorState error={error} onRetry={() => void refetch()} />
  if (isPending) return <PhoneSkeleton />

  const p = data
  const removed = p.removedAt !== null

  return (
    <>
      <PageHeader
        back={{ label: "All phones", link: { to: "/phones" } }}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {p.name}
            <span className="text-sm font-normal">
              {removed ? (
                <StatusWord tone="quiet">Removed</StatusWord>
              ) : (
                <StatusWord tone="done">Registered</StatusWord>
              )}
            </span>
          </span>
        }
        meta={
          <span>
            <Smartphone aria-hidden="true" />
            {[p.model, p.osVersion].filter(Boolean).join(" · ") || "Shared Effy phone"}
          </span>
        }
        actions={
          <>
            <ActivityButton />
            {canManage && !removed ? (
              <>
                <Button variant="outline" onClick={() => setDialog("rename")}>
                  <Pencil aria-hidden="true" />
                  Rename
                </Button>
                <Button variant="outline" data-tour="phone.remove" onClick={() => setDialog("remove")}>
                  <Trash2 aria-hidden="true" />
                  Remove…
                </Button>
              </>
            ) : null}
          </>
        }
      />

      <div className="ef-detail">
        <div className="ef-detail__main" data-tour="phone.sign-ins">
          <h2 className="mb-3 text-base font-semibold">Sign-ins on this phone</h2>
          <DataTable
            app="back-office"
            label="Sign-ins on this phone"
            list={phoneSessionsList}
            state={state}
            columns={columns}
            query={sessions}
            queryInput={input}
            empty={{ icon: Inbox, title: "Nobody has signed in on this phone yet" }}
            toolbar={
              <SearchBox
                label="Search sign-ins"
                placeholder="Search by driver…"
                value={state.draftQ}
                onChange={state.setQ}
              />
            }
          />
        </div>

        <aside className="ef-detail__aside">
          <Panel tour="phone.now" title="Now">
            <DetailRows
              tight
              rows={[
                {
                  label: "Signed in",
                  value: p.signedIn ? (
                    <>
                      <Link to="/drivers/$driverId" params={{ driverId: p.signedIn.driverId }} className="link">
                        {p.signedIn.name}
                      </Link>{" "}
                      · since {when(p.signedIn.since)}
                    </>
                  ) : (
                    "No one"
                  ),
                },
                { label: "Last reached Effy", value: ago(p.lastSeenAt) },
                { label: "Driver app", value: p.appVersion ?? dash },
                { label: "Wrong PINs, last 24 hours", value: String(p.wrongPinsToday) },
              ]}
            />
          </Panel>
          <Panel title="Registration">
            <DetailRows
              tight
              rows={[
                { label: "Registered", value: dateTime(p.registeredAt) },
                { label: "By", value: p.registeredBy },
                ...(p.removedAt
                  ? [
                      { label: "Removed", value: dateTime(p.removedAt) },
                      { label: "Removed by", value: p.removedBy ?? dash },
                      { label: "Why", value: p.removedReason ? REMOVED_LABEL[p.removedReason] : dash },
                    ]
                  : []),
              ]}
            />
          </Panel>
        </aside>
      </div>

      {canManage ? (
        <>
          <RenamePhoneDialog
            key={`rename-${p.revision}`}
            phone={p}
            open={dialog === "rename"}
            onOpenChange={(o) => setDialog(o ? "rename" : null)}
          />
          <RemovePhoneDialog
            phone={p}
            open={dialog === "remove"}
            onOpenChange={(o) => setDialog(o ? "remove" : null)}
          />
        </>
      ) : null}
      <ActivityLogDrawer
        app="back-office"
        log="bo-phone"
        title="Phone activity"
        description={`${p.name} - when it was set up, renamed or removed, and PINs that locked on it.`}
        api={api}
        path={activityPath(p.id)}
        queryKey={phoneQuery(p.id).queryKey}
        fileName={`phone-${p.name}-activity`}
      />
    </>
  )
}

function PhoneSkeleton() {
  return (
    <DetailPageSkeleton
      back={{ label: "All phones", link: { to: "/phones" } }}
      title={<Bone kind="title" className="w-48" />}
      meta={1}
      actions={3}
      main={
        <>
          <h2 className="mb-3 text-base font-semibold">Sign-ins on this phone</h2>
          <TableSkeleton columns={["Driver", "Started", "Ended", "How", "Why it ended"]} rows={5} />
        </>
      }
      aside={
        <>
          <PanelSkeleton title="Now">
            <DetailRowsSkeleton
              tight
              labels={["Signed in", "Last reached Effy", "Driver app", "Wrong PINs, last 24 hours"]}
            />
          </PanelSkeleton>
          <PanelSkeleton title="Registration">
            <DetailRowsSkeleton tight labels={["Registered", "By"]} />
          </PanelSkeleton>
        </>
      }
    />
  )
}
