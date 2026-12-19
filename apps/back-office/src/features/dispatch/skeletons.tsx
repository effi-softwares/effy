// 135: Dispatch and a route page while they read - the pages' own shapes, labels written out (2026-10-29 rule).
import { Clock, MapPin, Users } from "lucide-react"

import { DetailPageSkeleton, PageHeaderSkeleton, PanelSkeleton, TableSkeleton } from "@effy/web-kit/patterns"

export function DispatchSkeleton() {
  return (
    <>
      <PageHeaderSkeleton title="Dispatch" actions={1} />
      <div className="space-y-6">
        <PanelSkeleton title={<span className="flex items-center gap-2"><Clock aria-hidden="true" className="size-4" />Run</span>} flush>
          <TableSkeleton columns={["Route", "Driver", "Van", "Starts", "Drops", "Length", "Load", "Status"]} rows={3} />
        </PanelSkeleton>
        <PanelSkeleton title="Drivers without a route" icon={<Users aria-hidden="true" />} flush>
          <TableSkeleton columns={["Driver", "Why", "Location"]} rows={2} />
        </PanelSkeleton>
      </div>
    </>
  )
}

export function RouteSkeleton() {
  return (
    <DetailPageSkeleton
      back={{ label: "Dispatch", link: { to: "/dispatch" } }}
      actions={2}
      main={
        <PanelSkeleton title="Stops" icon={<MapPin aria-hidden="true" />} flush>
          <TableSkeleton columns={["#", "Stop", "Bags", "Status", "Times", ""]} rows={6} />
        </PanelSkeleton>
      }
    />
  )
}
