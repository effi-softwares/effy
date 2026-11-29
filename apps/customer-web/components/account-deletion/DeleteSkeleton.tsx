import { Bone, Loading } from "@/components/ui/skeletons"

import { DeletionTimelineSkeleton } from "./DeletionTimeline"

/** The review page's own shape while the server reads what deleting would mean. */
export function DeleteSkeleton() {
  return (
    <Loading label="Checking your account">
      <div className="space-y-6">
        <div className="grid gap-6 md:grid-cols-2">
          <div className="rounded-lg border bg-card p-6 shadow-xs">
            <DeletionTimelineSkeleton />
          </div>
          <div>
            <h2 className="mb-3 text-sm font-semibold">What&apos;s erased</h2>
            <div className="grid grid-cols-2 gap-3">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <Bone key={i} className="w-3/4" />
              ))}
            </div>
          </div>
        </div>
        <div className="rounded-lg border bg-card px-6 pt-5 pb-5 shadow-xs">
          <h2 className="mb-4 text-sm font-semibold">What we keep, and why</h2>
          <div className="space-y-4">
            {[0, 1, 2].map((i) => (
              <span key={i} className="flex flex-col gap-2">
                <Bone className="w-1/3" />
                <Bone kind="small" className="w-2/3" />
              </span>
            ))}
          </div>
        </div>
        <Bone kind="control" className="w-40" />
      </div>
    </Loading>
  )
}
