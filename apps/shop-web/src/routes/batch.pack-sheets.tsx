import { createRoute } from "@tanstack/react-router"

import { validateBatchSearch } from "@/features/batch/model"
import { PackSheetsScreen } from "@/features/batch/PackSheetsScreen"

import { appRoute } from "./app"

export const batchPackSheetsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "batch/pack-sheets",
  validateSearch: validateBatchSearch,
  component: PackSheetsRoute,
})

function PackSheetsRoute() {
  return <PackSheetsScreen search={batchPackSheetsRoute.useSearch()} />
}
