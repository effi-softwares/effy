import { createRoute } from "@tanstack/react-router"

import { withActivityLog } from "@effy/web-kit/activity-log"

import { HomeHeroEditorScreen } from "@/features/home-hero/HomeHeroEditorScreen"
import { HomeHeroListScreen } from "@/features/home-hero/HomeHeroListScreen"

import { appRoute } from "./app"

/** 126 Home hero: the slides at the top of the customer Home, in order. */
export const homeHeroIndexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "home-hero",
  validateSearch: (raw: Record<string, unknown>) => withActivityLog(raw),
  component: HomeHeroListScreen,
})

export const createHomeHeroSlideRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "home-hero/new",
  component: () => <HomeHeroEditorScreen />,
})

export const homeHeroSlideRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "home-hero/$slideId",
  component: function HomeHeroSlideRoute() {
    const { slideId } = homeHeroSlideRoute.useParams()
    return <HomeHeroEditorScreen slideId={slideId} />
  },
})
