import { createRoute } from "@tanstack/react-router"

import { ReturnsScreen } from "@/features/returns/ReturnsScreen"

import { appRoute } from "./app"

export const returnsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "returns",
  component: ReturnsScreen,
})
