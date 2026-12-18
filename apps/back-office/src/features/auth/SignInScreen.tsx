import { useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"

import { MapPinned, Package, Truck, type LucideIcon } from "lucide-react"

import { TEAM_REFUSAL_WORDS } from "@effy/shared-types"
import { OtpSignInCard } from "@effy/web-kit/console"

import { track } from "@/lib/telemetry"

import { sessionQuery } from "./queries"

export function SignInScreen({ next, accessEnded = false }: { next?: string; accessEnded?: boolean }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  async function finish() {
    await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 })
    void next
    navigate({ to: "/" })
  }

  return (
    <div className="grid min-h-dvh grid-cols-[repeat(auto-fit,minmax(min(100%,480px),1fr))] bg-background">
      <section className="flex min-h-dvh flex-col p-8 max-sm:p-5">
        <div className="flex items-center gap-2">
          <span aria-hidden="true" className="ef-logo">
            e<b>.</b>
          </span>
          <span className="font-semibold">Effy</span>
          <span className="text-muted-foreground">Back-Office</span>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center gap-4 py-8">
          {accessEnded ? (
            <p role="alert" className="w-full max-w-sm rounded-md border border-border bg-muted px-4 py-3 text-sm">
              {TEAM_REFUSAL_WORDS.accessEnded}
            </p>
          ) : null}
          <OtpSignInCard
            title="Effy Back-Office"
            chrome="page"
            onAuthenticated={finish}
            onSignInStarted={() => track({ name: "auth_sign_in_started" })}
            onOtpSubmitted={() => track({ name: "auth_otp_submitted" })}
            onSignInFailed={(reason) => track({ name: "auth_sign_in_failed", reason })}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          For Effy staff only. Every action is recorded against your account.
        </p>
      </section>
      <aside className="flex min-h-dvh flex-col justify-between border-l border-border bg-muted p-12 max-md:hidden">
        <span className="text-4xl leading-none font-bold tracking-[-0.04em]">
          effy<b className="text-success">.</b>
        </span>
        <ul className="max-w-110 space-y-4">
          {ASIDE.map((a) => (
            <li key={a.title} className="flex gap-3">
              <span className="grid size-9 flex-none place-items-center rounded-lg bg-primary-muted text-primary [&_svg]:size-4">
                <a.icon aria-hidden="true" />
              </span>
              <div>
                <div className="font-medium">{a.title}</div>
                <div className="text-sm text-muted-foreground">{a.body}</div>
              </div>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">Effy Back-Office</p>
      </aside>
    </div>
  )
}

const ASIDE: readonly { icon: LucideIcon; title: string; body: string }[] = [
  { icon: Package, title: "Orders and dispatch", body: "Where every order is, who has it, and what needs a person." },
  { icon: Truck, title: "Drivers, vehicles and warehouses", body: "The people and places that move Effy's deliveries." },
  {
    icon: MapPinned,
    title: "Delivery, pricing and the catalogue",
    body: "Where Effy delivers, what it costs, and what is on sale.",
  },
]
