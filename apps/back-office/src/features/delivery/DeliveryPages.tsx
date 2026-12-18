import { PageHeader } from "@effy/web-kit/patterns"
import { useTourPage } from "@effy/web-kit/tour"

import { useSessionRoles } from "@/features/auth/useSessionRoles"

import { canManageDelivery } from "./access"
import { CoveragePanel } from "./coverage/CoveragePanel"
import { PricingPanel } from "./pricing/PricingPanel"

/** Settings › Delivery: Coverage and Delivery fees, one route each; Delivery days is its own screen. */
export function DeliveryCoverageScreen() {
  useTourPage("delivery-coverage", { status: "ready" })
  return <CoveragePanel canManage={canManageDelivery(useSessionRoles())} />
}

export function DeliveryPricingScreen() {
  useTourPage("delivery-pricing", { status: "ready" })
  return (
    <>
      <PageHeader
        title="Delivery fees"
        description="The fee plans for Effy delivery and courier delivery, the courier switch and estimate, the pricing point and the cost model."
      />
      <PricingPanel canManage={canManageDelivery(useSessionRoles())} />
    </>
  )
}
