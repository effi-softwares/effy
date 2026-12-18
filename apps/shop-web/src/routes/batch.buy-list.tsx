import { createRoute, useNavigate } from "@tanstack/react-router"

import { BuyListScreen, validateBuyListSearch } from "@/features/batch/BuyListScreen"

import { appRoute } from "./app"

export const batchBuyListRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "batch/buy-list",
  validateSearch: validateBuyListSearch,
  component: BuyListRoute,
})

function BuyListRoute() {
  const search = batchBuyListRoute.useSearch()
  const navigate = useNavigate()
  return (
    <BuyListScreen
      search={search}
      onSearchChange={(next) => void navigate({ to: "/batch/buy-list", search: next, replace: true })}
    />
  )
}
