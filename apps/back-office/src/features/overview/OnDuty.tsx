import { useQuery } from "@tanstack/react-query"
import { Link } from "@tanstack/react-router"
import { ArrowRight } from "lucide-react"

import { Avatar, AvatarFallback, Button } from "@effy/design-system/ui"
import { Bone, DotWord, Loading } from "@effy/web-kit/patterns"

import { initialsOf } from "@/components/shell/identity"
import { dutyQuery } from "@/features/drivers/queries"

import { plural } from "./model"
import { at12 } from "./overviewFormat"
import { CouldNotLoad, Section } from "./Section"

type Tone = "alert" | "on"

/** Who is working, problems first. `toGo` is today's Effy packages not yet delivered. */
export function OnDuty({ toGo }: { toGo: number | undefined }) {
  const duty = useQuery(dutyQuery())
  const onDuty = duty.data?.onDuty ?? []
  const late = onDuty.find((d) => d.pastExpectedEnd)

  // 133: what each driver is doing is the driver engine's (spec C); here, who is on and who is past their finish.
  const drivers = onDuty
    .map((d) => {
      const [word, tone]: [string, Tone] = d.pastExpectedEnd ? ["Past finish", "alert"] : ["On duty", "on"]
      return {
        d,
        word,
        tone,
        doing: `Since ${at12(d.onDutySince)}${d.expectedEndAt ? ` · expects to finish ${at12(d.expectedEndAt)}` : ""}`,
      }
    })
    .sort((a, b) => (a.tone === b.tone ? 0 : a.tone === "alert" ? -1 : 1) || a.d.driverName.localeCompare(b.d.driverName))

  return (
    <Section
      id="ov-duty-t"
      tour="overview.duty"
      order={3}
      title="On duty now"
      description={
        duty.data
          ? `${plural(onDuty.length, "driver")}${toGo !== undefined ? ` · ${plural(toGo, "package")} still to deliver today` : ""}`
          : undefined
      }
      actions={
        <Button variant="ghost" size="sm" asChild>
          <Link to="/drivers">
            Drivers
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      }
    >
      {duty.isError ? (
        <CouldNotLoad what="who is on duty" service="fleet service" />
      ) : duty.isPending ? (
        <Loading label="Loading who is on duty">
          <ul>
            {[0, 1, 2].map((i) => (
              <li key={i} className="grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-2.5 border-t py-2">
                <Bone className="size-8 rounded-lg" />
                <span className="space-y-1.5">
                  <Bone className="h-3 w-24" />
                  <Bone className="h-3 w-44" />
                </span>
                <Bone className="h-3 w-12" />
              </li>
            ))}
          </ul>
        </Loading>
      ) : drivers.length === 0 ? (
        <p className="border-t py-3.5 text-sm text-muted-foreground">
          {toGo ? "Nobody is on duty." : "Nobody is on duty yet."} Drivers go on duty in the driver app.
        </p>
      ) : (
        <ul>
          {drivers.map(({ d, word, tone, doing }) => (
            <li
              key={d.driverId}
              className="grid grid-cols-[32px_minmax(0,1fr)_auto] items-center gap-x-2.5 border-t py-2"
            >
              <Avatar className="size-8 rounded-lg">
                <AvatarFallback className="rounded-lg text-xs">{initialsOf(d.driverName)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0">
                <Link to="/drivers/$driverId" params={{ driverId: d.driverId }} className="link">
                  {d.driverName}
                </Link>
                <small className="block truncate text-[13px] leading-[18px] text-muted-foreground" title={doing}>
                  {doing}
                </small>
              </div>
              <DotWord tone={tone}>{word}</DotWord>
            </li>
          ))}
        </ul>
      )}
      {late ? (
        <div className="flex items-center gap-2.5 border-t pt-2.5 text-[13px] text-muted-foreground">
          <span className="min-w-0 flex-1">
            {late.driverName}’s shift is running long
            {late.expectedEndAt ? ` - expected to finish ${at12(late.expectedEndAt)}` : ""}.
          </span>
          <Button variant="outline" size="sm" asChild>
            <Link to="/drivers/$driverId" params={{ driverId: late.driverId }}>
              Review
            </Link>
          </Button>
        </div>
      ) : null}
    </Section>
  )
}
