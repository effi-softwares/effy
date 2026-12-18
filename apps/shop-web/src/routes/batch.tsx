import { createRoute, useNavigate } from "@tanstack/react-router"

import { BatchScreen } from "@/features/batch/BatchScreen"
import { validateBatchSearch } from "@/features/batch/model"

import { appRoute } from "./app"

export const batchRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "batch",
  validateSearch: validateBatchSearch,
  component: BatchRoute,
})

function BatchRoute() {
  const search = batchRoute.useSearch()
  const navigate = useNavigate()
  return <BatchScreen search={search} onSearchChange={(next) => void navigate({ to: "/batch", search: next, replace: true })} />
}
