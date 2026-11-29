import { Check } from "lucide-react"
import { clsx } from "clsx"
import type { DeletionStep } from "@effy/shared-types"

import { Bone } from "@/components/ui/skeletons"

/**
 * What happens, and when: closed, restore until, erased (boards 11, 12, 14). The dots say it by colour and shape only, so
 * each step starts with the word a screen reader needs.
 */
export function DeletionTimeline({ steps }: { steps: readonly DeletionStep[] }) {
  return (
    <ol className="text-left">
      {steps.map((s, i) => (
        <li key={s.title} className="relative flex gap-3 pb-4 last:pb-0">
          {i < steps.length - 1 && <span aria-hidden="true" className="absolute top-6 bottom-0 left-2.25 w-0.5 rounded-full bg-border" />}
          <span
            aria-hidden="true"
            className={clsx(
              "mt-0.5 grid size-5 shrink-0 place-items-center rounded-full border-2 bg-card",
              s.state === "done" && "border-foreground bg-foreground text-background",
              s.state === "now" && "border-primary",
              s.state === "later" && "border-foreground",
            )}
          >
            {s.state === "done" && <Check className="size-3" strokeWidth={3} />}
            {s.state === "now" && <span className="size-2 rounded-full bg-primary" />}
          </span>
          <span className="min-w-0">
            <span className="sr-only">{s.spoken}: </span>
            <span className="block text-xs leading-5 font-medium text-muted-foreground">{s.when}</span>
            <span className="block text-sm leading-5 font-semibold">{s.title}</span>
            <span className="block text-sm leading-5 text-muted-foreground">{s.detail}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}

export function DeletionTimelineSkeleton() {
  return (
    <div className="space-y-4">
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex gap-3">
          <Bone kind="chip" className="size-5 rounded-full" />
          <span className="flex flex-1 flex-col gap-1.5">
            <Bone kind="small" className="w-1/4" />
            <Bone className="w-1/2" />
            <Bone kind="small" className="w-2/3" />
          </span>
        </div>
      ))}
    </div>
  )
}
