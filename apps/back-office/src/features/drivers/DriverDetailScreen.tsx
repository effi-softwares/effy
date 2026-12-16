import { useState } from "react"

import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import {
  BadgeCheck,
  Car,
  IdCard,
  Inbox,
  Mail,
  Pencil,
  Send,
  ShieldCheck,
  Truck,
  UserRound,
  Warehouse,
} from "lucide-react"

import {
  Avatar,
  AvatarFallback,
  Button,
  Tabs,
  TabsContent,
  TabsCount,
  TabsList,
  TabsTrigger,
} from "@effy/design-system/ui"
import { ActivityButton, ActivityLogDrawer, useActivityLog } from "@effy/web-kit/activity-log"
import { ErrorState, useHeaderDetail } from "@effy/web-kit/console"
import { ERASED_WORD, type AdminDriverProfile } from "@effy/shared-types"

import {
  Bone,
  Callout,
  DetailPageSkeleton,
  DetailRows,
  DetailRowsSkeleton,
  DotWord,
  MoreActions,
  PageHeader,
  Panel,
  PanelSkeleton,
  ResponsiveSheet,
  StatusWord,
} from "@effy/web-kit/patterns"
import { initialsOf } from "@/components/shell/identity"
import { DirectMessageDialog } from "@/features/messages/components/DirectMessageDialog"
import { MESSAGES_ROOT } from "@/features/messages/queries"
import { receivedPath } from "@/features/messages/repo"
import { useSessionRoles } from "@/features/auth/useSessionRoles"
import { api } from "@/lib/api"

import { CapabilityEditor } from "./components/CapabilityEditor"
import { DriverDataPanel } from "./components/DriverDataPanel"
import { DriverPinPanel } from "./components/DriverPinPanel"
import { ProfileEditForm } from "./components/ProfileEditForm"
import { StatusControl } from "./components/StatusControl"
import { canManageDrivers } from "./access"
import { BLOCKED_LABEL, formatDate, formatDateTime, STATUS_LABEL, STATUS_MEANING } from "./model"
import { driverDetailQuery, driverKeys } from "./queries"
import { tourStatus, useTourPage } from "@effy/web-kit/tour"

const dash = <span className="text-muted-foreground">-</span>

function statusTone(s: AdminDriverProfile["status"]) {
  return s === "active" ? "done" : s === "suspended" ? "problem" : "quiet"
}

function daysUntil(iso: string | null): string | null {
  if (!iso) return null
  const days = Math.round((Date.parse(iso) - Date.now()) / 86_400_000)
  if (Number.isNaN(days)) return null
  if (days < 0) return "Expired"
  if (days === 0) return "Today"
  return `In ${days} ${days === 1 ? "day" : "days"}`
}

export function DriverDetailScreen({ driverId }: { driverId: string }) {
  const roles = useSessionRoles()
  const canManage = canManageDrivers(roles)
  const [editing, setEditing] = useState(false)
  // One activity drawer (104): the driver's own log, or (112) the messages Effy sent them.
  const [log, setLog] = useState<"driver" | "messages">("driver")
  const [messaging, setMessaging] = useState(false)
  const { show: openLog } = useActivityLog()

  const { data, error, isPending, isError, refetch } = useQuery(driverDetailQuery(driverId))
  useTourPage("driver", { status: tourStatus({ isSuccess: !isPending && !isError, isError }) })
  useHeaderDetail(data?.name ?? null)

  if (isError) return <ErrorState error={error} onRetry={() => void refetch()} />
  if (isPending) return <DriverSkeleton />

  const d: AdminDriverProfile = data
  // 131: an erased field reads "Erased", never blank or "not set".
  const gone = d.personalErased ? ERASED_WORD : dash
  const onDuty = d.dutyState === "on_duty"
  const expiry = daysUntil(d.credentials.licenceExpiresOn)

  return (
    <>
      <PageHeader
        back={{ label: "All drivers", link: { to: "/drivers" } }}
        title={
          <span className="flex items-center gap-3">
            <Avatar aria-hidden="true" className="size-12">
              <AvatarFallback className="text-base bg-primary-muted text-primary">{initialsOf(d.name)}</AvatarFallback>
            </Avatar>
            <span className="min-w-0">
              {d.name}
              <span className="mt-1 flex flex-wrap items-center gap-3 text-sm font-normal">
                <StatusWord tone={statusTone(d.status)}>{STATUS_LABEL[d.status]}</StatusWord>
                {onDuty ? <DotWord tone="busy">on duty now</DotWord> : <DotWord tone="off">off duty</DotWord>}
              </span>
            </span>
          </span>
        }
        meta={
          <>
            <span>
              <Mail aria-hidden="true" />
              {d.workEmail}
            </span>
            {d.hub ? (
              <span>
                <Warehouse aria-hidden="true" />
                Hub · {d.hub}
              </span>
            ) : null}
            {d.vehicle.plate ? (
              <span>
                <Truck aria-hidden="true" />
                <span className="font-mono">{d.vehicle.plate}</span>
                {d.vehicle.type ? ` · ${d.vehicle.type}` : ""}
              </span>
            ) : null}
          </>
        }
        actions={
          <>
            {canManage ? (
              <Button variant="outline" onClick={() => setEditing(true)}>
                <Pencil aria-hidden="true" />
                Edit profile
              </Button>
            ) : null}
            {/* The page's own log: the drawer switches back to it before the button opens it. */}
            <span className="contents" onClickCapture={() => setLog("driver")}>
              <ActivityButton />
            </span>
            <MoreActions
              actions={[
                {
                  label: "Send message",
                  icon: Send,
                  onSelect: () => setMessaging(true),
                  disabled: d.status !== "active",
                  hint: "Not active",
                },
                {
                  label: "Messages received",
                  icon: Inbox,
                  onSelect: () => {
                    setLog("messages")
                    openLog()
                  },
                },
              ]}
            />
          </>
        }
      />

      {d.blockedReasons.length > 0 ? (
        <Callout tone="destructive" title="This driver cannot be given work.">
          {d.blockedReasons.map((r) => BLOCKED_LABEL[r]).join(" · ")}
        </Callout>
      ) : null}

      {d.accountState !== "ok" ? (
        <Callout tone="destructive" title="This driver is only half set up.">
          {d.accountState === "record_only"
            ? "There is a record but no sign-in account, so they cannot use the driver app. This needs fixing outside the console."
            : "There is a sign-in account with no record behind it."}
        </Callout>
      ) : null}

      <div className="ef-detail">
        <div className="ef-detail__main">
          <Tabs defaultValue="profile">
            <div className="ef-tabsbar">
              <div className="ef-tabsbar__list">
                <TabsList data-tour="driver.sections" aria-label="Driver sections">
                  <TabsTrigger value="profile">
                    <UserRound aria-hidden="true" />
                    Profile
                  </TabsTrigger>
                  <TabsTrigger value="clearances">
                    <ShieldCheck aria-hidden="true" />
                    Clearances
                    <TabsCount>{d.capabilities.length}</TabsCount>
                  </TabsTrigger>
                </TabsList>
              </div>
            </div>

            <TabsContent value="profile" className="ef-tabpanel">
              <Panel title="Identity and contact" icon={<IdCard aria-hidden="true" />}>
                <DetailRows
                  rows={[
                    { label: "Name", value: d.name },
                    {
                      label: "Work email",
                      value: (
                        <>
                          {d.workEmail}
                          <div className="mt-0.5 block text-sm text-muted-foreground">
                            The sign-in identity. It cannot be changed here.
                          </div>
                        </>
                      ),
                    },
                    { label: "Phone", value: d.contactPhone ?? gone },
                    {
                      label: "Emergency contact",
                      value:
                        d.emergencyContact.name || d.emergencyContact.phone
                          ? [d.emergencyContact.name, d.emergencyContact.phone].filter(Boolean).join(" · ")
                          : gone,
                    },
                  ]}
                />
              </Panel>
              <Panel tour="driver.licence" title="Work assignment" icon={<Car aria-hidden="true" />}>
                <DetailRows
                  rows={[
                    { label: "Hub", value: d.hub ?? dash },
                    {
                      label: "Vehicle",
                      value: d.vehicle.type ? (
                        <>
                          {d.vehicle.type}
                          {d.vehicle.plate ? ` · ${d.vehicle.plate}` : ""}
                          <div className="mt-0.5 block text-sm text-muted-foreground">
                            Issued from the vehicle's record
                          </div>
                        </>
                      ) : (
                        <>
                          {dash}
                          <div className="mt-0.5 block text-sm text-muted-foreground">
                            Issue one from a{" "}
                            <Link to="/vehicles" className="link">
                              vehicle's record
                            </Link>
                            .
                          </div>
                        </>
                      ),
                    },
                    {
                      label: "Registration plate",
                      value: d.vehicle.plate ? <span className="font-mono">{d.vehicle.plate}</span> : dash,
                    },
                    { label: "Licence", value: d.credentials.licenceReference ?? gone },
                    { label: "Licence class", value: d.credentials.licenceClass ?? gone },
                    {
                      label: "Licence expires",
                      value: d.credentials.licenceExpiresOn ? (
                        <>
                          {formatDate(d.credentials.licenceExpiresOn)}
                          {expiry ? <div className="mt-0.5 block text-sm text-muted-foreground">{expiry}</div> : null}
                        </>
                      ) : (
                        gone
                      ),
                    },
                  ]}
                />
              </Panel>
            </TabsContent>

            <TabsContent value="clearances" className="ef-tabpanel">
              <Panel
                tour="driver.clearances"
                title="Cleared for"
                icon={<BadgeCheck aria-hidden="true" />}
                description="Each clearance is one kind of work in one area, or everywhere."
              >
                <CapabilityEditor driverId={driverId} />
              </Panel>
            </TabsContent>
          </Tabs>
        </div>

        <aside className="ef-detail__aside">
          <Panel tour="driver.employment" title="Employment">
            <div className="space-y-4">
              <div>
                <StatusWord tone={statusTone(d.status)}>{STATUS_LABEL[d.status]}</StatusWord>
                <p className="mt-0.5 block text-sm text-muted-foreground mt-2">{STATUS_MEANING[d.status]}</p>
              </div>
              <DetailRows
                tight
                rows={[
                  { label: "Since", value: formatDateTime(d.statusChangedAt) },
                  { label: "Reason", value: d.statusReason ?? dash },
                  { label: "Started on", value: formatDate(d.startedOn) },
                  { label: "Notes", value: d.notes ?? gone },
                ]}
              />
              {canManage ? <StatusControl driver={d} /> : null}
            </div>
          </Panel>
          <DriverDataPanel driver={d} isAdmin={roles.includes("admin")} />
          <DriverPinPanel driver={d} canManage={canManage} />
          <Panel title="Today">
            <div className="space-y-3">
              {onDuty ? <StatusWord tone="moving">On duty</StatusWord> : <StatusWord tone="quiet">Off duty</StatusWord>}
              <p className="mt-0.5 block text-sm text-muted-foreground">
                {onDuty
                  ? "Signed in to the driver app and taking work."
                  : "Not on duty. Work is offered once they start a shift."}
              </p>
              <Button variant="outline" size="sm" asChild>
                <Link to="/drivers">All drivers</Link>
              </Button>
            </div>
          </Panel>
        </aside>
      </div>

      {canManage ? (
        <ResponsiveSheet open={editing} onOpenChange={setEditing} title="Edit profile" description={d.name} wide>
          <ProfileEditForm driver={d} onDone={() => setEditing(false)} />
        </ResponsiveSheet>
      ) : null}
      {log === "messages" ? (
        <ActivityLogDrawer
          key="messages"
          app="back-office"
          log="bo-messages-received"
          title="Messages received"
          description={`${d.name} - every message Effy sent them from Messages, and whether they opened it.`}
          api={api}
          path={receivedPath("driver", d.id)}
          queryKey={[...MESSAGES_ROOT, "received", "driver", d.id]}
          fileName={`messages-${d.name}`}
        />
      ) : null}
      <DirectMessageDialog audience="driver" id={d.id} name={d.name} open={messaging} onOpenChange={setMessaging} />
      {log === "driver" ? (
        <ActivityLogDrawer
          key="driver"
          app="back-office"
          log="bo-driver"
          title="Driver activity"
          description={`${d.name} - who changed what: profile, status, clearances, duty and work.`}
          api={api}
          path={`/fleet/v1/drivers/${d.id}/audit`}
          queryKey={driverKeys.detail(d.id)}
          fileName={`driver-${d.name}-activity`}
        />
      ) : null}
    </>
  )
}

function DriverSkeleton() {
  return (
    <DetailPageSkeleton
      back={{ label: "All drivers", link: { to: "/drivers" } }}
      title={
        <span className="flex items-center gap-3">
          <Bone kind="avatar" className="size-12" />
          <span className="flex flex-col gap-2">
            <Bone kind="title" className="w-48" />
            <Bone kind="small" className="w-36" />
          </span>
        </span>
      }
      meta={3}
      actions={2}
      tabs={[
        <>
          <UserRound aria-hidden="true" />
          Profile
        </>,
        <>
          <ShieldCheck aria-hidden="true" />
          Clearances
        </>,
      ]}
      main={
        <>
          <PanelSkeleton title="Identity and contact" icon={<IdCard aria-hidden="true" />}>
            <DetailRowsSkeleton labels={["Name", "Work email", "Phone", "Emergency contact"]} />
          </PanelSkeleton>
          <PanelSkeleton title="Work assignment" icon={<Car aria-hidden="true" />}>
            <DetailRowsSkeleton
              labels={["Hub", "Vehicle", "Registration plate", "Licence", "Licence class", "Licence expires"]}
            />
          </PanelSkeleton>
        </>
      }
      aside={
        <>
          <PanelSkeleton title="Employment">
            <div className="space-y-4">
              <Bone kind="chip" />
              <DetailRowsSkeleton tight labels={["Since", "Reason", "Started on", "Notes"]} />
            </div>
          </PanelSkeleton>
          <PanelSkeleton title="Signing in on Effy phones">
            <DetailRowsSkeleton tight labels={["PIN", "Signed in on"]} />
          </PanelSkeleton>
          <PanelSkeleton title="Today">
            <div className="space-y-3">
              <Bone kind="chip" />
              <Bone className="w-4/5" />
            </div>
          </PanelSkeleton>
        </>
      }
    />
  )
}
