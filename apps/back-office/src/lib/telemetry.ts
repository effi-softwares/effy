import { createTelemetry } from "@effy/web-kit"
import { setListEventSink, type ListEvent } from "@effy/web-kit/data-table"

import { config } from "./env"

type AnalyticsEvent =
  | { name: "auth_sign_in_started" }
  | { name: "auth_otp_submitted" }
  | { name: "auth_sign_in_succeeded"; subject: string }
  | { name: "auth_sign_in_failed"; reason: string }
  | { name: "auth_signed_out" }
  | { name: "sw_update_applied" }
  | { name: "admin_area_access_denied" }
  | { name: "shop_created"; shopId: string }
  | { name: "shop_updated"; shopId: string }
  | { name: "shop_status_changed"; shopId: string }
  | { name: "shop_pack_scanning_changed"; required: boolean }
  // Guided tours (107): the tour key, step numbers and the person's role NAME only.
  | {
      name: "tour_started"
      tour: string
      version: number
      via: "auto" | "help" | "search" | "all-tours"
      role?: string
    }
  | { name: "tour_finished"; tour: string; version: number; role?: string }
  | { name: "tour_closed"; tour: string; version: number; step: number; of: number; role?: string }
  | { name: "tour_declined"; tour: string; version: number; role?: string }
  | { name: "promotion_action"; promotionId: string; action: "publish" | "pause" | "resume" | "end" | "archive" }
  | { name: "promotion_group_changed"; groupId: string }
  | { name: "promotion_skin_saved"; skinId: string; layout: string; created: boolean }
  | { name: "promotion_image_added"; promotionId: string }
  | { name: "shop_deleted"; shopId: string }
  | { name: "shop_user_provisioned"; shopId: string }
  | { name: "shop_user_role_changed"; shopId: string }
  | { name: "shop_user_status_changed"; shopId: string }
  | { name: "taxonomy_category_created"; categoryId: string; depth: number }
  | { name: "taxonomy_attribute_created"; attributeId: string }
  | { name: "driver_created"; driverId: string }
  // 124: an Effy phone or a driver's PIN - what was done, never a name, a code or a PIN.
  | { name: "phone_registered" }
  | { name: "phone_changed"; action: "renamed" | "removed" }
  | { name: "driver_pin_changed"; action: "unlocked" | "cleared" }
  // 119: a back-office team change - the action and the role only, never a name or an email.
  | { name: "team_member_added"; role: string }
  | { name: "team_member_changed"; action: string; role?: string }
  | { name: "driver_status_changed"; driverId: string; status: string }
  // 135: Dispatch and Exceptions - what was done, never a name or an address.
  | { name: "dispatch_drop_moved"; toWaiting: boolean }
  | { name: "run_replanned"; planNow: boolean }
  | { name: "route_ended" }
  | { name: "exception_resolved"; list: "not_delivered" | "retrying" | "could_not_deliver"; action: "move_day" | "cancel" }
  | {
      name: "product_review_decided"
      productId: string
      kind: "new_product" | "change"
      decision: "approved" | "sent_back"
      marginSet: boolean
    }
  | { name: "product_margin_set"; productId: string }

const telemetry = createTelemetry<AnalyticsEvent | ListEvent>({
  key: config.posthogKey(),
  host: config.posthogHost(),
  surface: "back-office",
  enabled: config.telemetryEnabled(),
})

export const initTelemetry = () => {
  telemetry.init()
  // 103: every console list reports being shown and filtered (list id and mode only).
  setListEventSink(telemetry.track)
}
export const track = telemetry.track
export const reportError = telemetry.reportError
