import { createRoute } from "@tanstack/react-router"

import { withActivityLog } from "@effy/web-kit/activity-log"

import { PhoneRecordScreen } from "@/features/phones/PhoneRecordScreen"
import { PhonesListScreen } from "@/features/phones/PhonesListScreen"
import { phoneSessionsList, phonesList } from "@/features/phones/model"

import { appRoute } from "./app"

export const phonesIndexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "phones",
  validateSearch: (raw: Record<string, unknown>) => ({ ...phonesList.validateSearch(raw) }),
  component: PhonesListScreen,
})

export const phoneRecordRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "phones/$phoneId",
  validateSearch: (raw: Record<string, unknown>) => ({
    ...phoneSessionsList.validateSearch(raw),
    ...withActivityLog(raw),
  }),
  component: PhoneRecordRouteComponent,
})

function PhoneRecordRouteComponent() {
  const { phoneId } = phoneRecordRoute.useParams()
  return <PhoneRecordScreen phoneId={phoneId} />
}
