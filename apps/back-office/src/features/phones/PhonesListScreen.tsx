import { useQuery } from "@tanstack/react-query"
import { useSearch } from "@tanstack/react-router"
import { CircleAlert, Smartphone } from "lucide-react"

import { Avatar, AvatarFallback } from "@effy/design-system/ui"
import type { PhoneRow } from "@effy/shared-types"
import {
  DataTable,
  Facet,
  ListPage,
  listQueryOptions,
  SearchBox,
  useListState,
  viewsQueryOptions,
  ViewSelect,
  type EffyColumnDef,
} from "@effy/web-kit/data-table"
import { PageHeader } from "@effy/web-kit/patterns"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

import { useSessionRoles } from "@/features/auth/useSessionRoles"
import { canManageDrivers } from "@/features/drivers/access"

import { AddPhoneDialog } from "./components/AddPhoneDialog"
import { ago, formatDate, METHOD_LABEL, PHONE_LIST_VIEWS, phonesList, when, type PhoneListView } from "./model"
import { PHONES_ROOT } from "./queries"
import { fetchPhonePage, fetchPhoneViews } from "./repo"

const KEY = [...PHONES_ROOT, "list"] as const
const VIEW_LABEL: Record<PhoneListView, string> = { registered: "In use", removed: "Removed" }

const columns: EffyColumnDef<PhoneRow>[] = [
  {
    id: "phone",
    header: "Phone",
    cell: ({ row }) => (
      <span className="min-w-0">
        <span className="block">{row.original.name}</span>
        <span className="block text-sm text-muted-foreground">
          {[row.original.review ? "Store reviewer's phone" : null, row.original.model, row.original.appVersion ? `Driver app ${row.original.appVersion}` : null]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
    ),
    meta: { label: "Phone", identifying: true, phone: "primary", sortKey: "name" },
  },
  {
    id: "signedIn",
    header: () => <span data-tour="phones.signed-in">Signed in now</span>,
    cell: ({ row }) => {
      const s = row.original.signedIn
      if (!s) return <span className="text-muted-foreground">No one</span>
      return (
        <span className="flex items-center gap-3">
          <Avatar aria-hidden="true" className="max-md:hidden">
            <AvatarFallback>{s.initials}</AvatarFallback>
          </Avatar>
          <span className="min-w-0">
            <span className="block">{s.name}</span>
            <span className="block text-sm text-muted-foreground">
              Since {when(s.since)} · {METHOD_LABEL[s.method]}
            </span>
          </span>
        </span>
      )
    },
    meta: { label: "Signed in now", phone: "trail" },
  },
  {
    id: "lastSeen",
    header: () => <span data-tour="phones.last-seen">Last reached Effy</span>,
    cell: ({ row }) =>
      row.original.stale ? (
        <span className="inline-flex items-center gap-1.5 font-medium">
          <CircleAlert aria-hidden="true" className="size-3.5" />
          {ago(row.original.lastSeenAt)}
          <span className="sr-only">. Not seen for a week: check it is still at quarters.</span>
        </span>
      ) : (
        ago(row.original.lastSeenAt)
      ),
    meta: { label: "Last reached Effy", sortKey: "lastSeen" },
  },
  {
    id: "registered",
    header: "Registered",
    cell: ({ row }) => (
      <span className="min-w-0">
        <span className="block">{formatDate(row.original.registeredAt)}</span>
        <span className="block text-sm text-muted-foreground">{row.original.registeredBy}</span>
      </span>
    ),
    meta: { label: "Registered", priority: 2, sortKey: "registered" },
  },
]

/** Fleet › Phones (124): the phones drivers share. */
export function PhonesListScreen() {
  const canManage = canManageDrivers(useSessionRoles())
  const search = useSearch({ strict: false }) as Record<string, unknown>
  const state = useListState(phonesList, search)
  const input = { key: KEY, list: phonesList, view: state.view, fetch: fetchPhonePage }
  const query = useQuery(listQueryOptions(input))
  useTourPage("phones", { status: tourStatus(query) })
  const views = useQuery(
    viewsQueryOptions({ key: KEY, list: phonesList, view: state.view, except: ["view"], fetch: fetchPhoneViews }),
  )
  const view: PhoneListView = state.view.filters.view ?? "registered"

  return (
    <ListPage
      header={
        <PageHeader
          title="Phones"
          description="Effy phones drivers share. On these a driver signs in by tapping their name and entering their own PIN. Any other phone keeps the email code."
          actions={canManage ? <AddPhoneDialog /> : undefined}
        />
      }
    >
      <DataTable
        app="back-office"
        label="Phones"
        list={phonesList}
        state={state}
        columns={columns}
        query={query}
        queryInput={input}
        viewFilters={["view"]}
        rowHref={(p) => ({ to: "/phones/$phoneId", params: { phoneId: p.id } })}
        empty={{
          icon: Smartphone,
          title: view === "removed" ? "No phones have been removed" : "No Effy phones yet",
          description:
            view === "removed" ? undefined : "Add the first one, and drivers can sign in on it with their own PIN.",
        }}
        toolbar={
          <>
            <ViewSelect
              tour="phones.views"
              label="Phone views"
              value={view}
              onChange={(v) => state.setFilter("view", v === "registered" ? undefined : v)}
              options={PHONE_LIST_VIEWS.map((v) => ({ value: v, label: VIEW_LABEL[v], count: views.data?.views[v] }))}
            />
            <Facet
              label="Signed in"
              anyLabel="Anyone"
              value={state.view.filters.signedIn ?? null}
              onChange={(v) => state.setFilter("signedIn", v ?? undefined)}
              options={[
                { value: "someone", label: "Someone" },
                { value: "no_one", label: "No one" },
              ]}
            />
            <SearchBox
              tour="phones.search"
              label="Search phones"
              placeholder="Search by phone or driver…"
              value={state.draftQ}
              onChange={state.setQ}
            />
          </>
        }
      />
    </ListPage>
  )
}
