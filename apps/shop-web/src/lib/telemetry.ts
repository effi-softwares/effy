import { createTelemetry } from "@effy/web-kit"
import { setListEventSink, type ListEvent } from "@effy/web-kit/data-table"

import { config } from "./env"

type ShopAnalyticsEvent =
  | { name: "shop_auth_sign_in_started" }
  | { name: "shop_auth_otp_submitted" }
  | { name: "shop_auth_sign_in_succeeded"; subject: string }
  | { name: "shop_auth_sign_in_failed"; reason: string }
  | { name: "shop_auth_signed_out" }
  | { name: "shop_assignment_missing" }
  | { name: "product_create_started" }
  | { name: "category_suggestion_chosen"; rank: number }
  | { name: "category_searched" }
  | { name: "category_browsed"; depth: number }
  | { name: "product_created"; productId: string }
  | { name: "product_edit_saved"; productId: string }
  | { name: "product_variants_saved"; productId: string; variantCount: number }
  | { name: "stock_table_saved"; productId: string; mode: "receive" | "count"; sizes: number }
  | { name: "product_variant_state_changed"; productId: string; state: "active" | "inactive" | "removed" }
  | { name: "product_archived"; productId: string }
  | { name: "product_submitted_for_review"; productId: string }
  | { name: "product_review_withdrawn"; productId: string }
  | { name: "catalog_search" }
  | { name: "catalog_filter_applied" }
  | { name: "availability_viewed" }
  | { name: "availability_toggled"; onSale: boolean }
  | { name: "shop_order_queue_viewed"; state: "active" | "completed" }
  // Guided tours (106): the tour key and step numbers only.
  | { name: "tour_started"; tour: string; version: number; via: "auto" | "help" | "search" | "all-tours" }
  | { name: "tour_finished"; tour: string; version: number }
  | { name: "tour_closed"; tour: string; version: number; step: number; of: number }
  | { name: "tour_declined"; tour: string; version: number }
  | { name: "shop_order_opened"; fulfillmentId: string; status: string }
  | { name: "shop_order_state_changed"; fulfillmentId: string; from: string; to: string }
  | { name: "shop_order_reversed"; fulfillmentId: string }
  | { name: "shop_order_item_gathered"; fulfillmentId: string }
  // Bags. Counts and ids only; never a code, name or address.
  | { name: "parcels_declared"; fulfillmentId: string; count: number }
  | { name: "labels_printed"; orders: number; count: number; layout: string; path: string }
  | { name: "pack_scanned"; fulfillmentId: string }
  // The warehouse's day (134). Counts, reasons and flags only.
  | { name: "batch_viewed"; state: "preview" | "fixed" }
  | { name: "buy_list_printed"; rows: number }
  | { name: "pack_sheets_printed"; scope: "batch" | "one"; count: number }
  | { name: "cant_supply_confirmed"; reason: string }
  | { name: "courier_sent"; with_link: boolean }
  | { name: "return_scanned"; outcome: string }
  | { name: "shop_staff_invited"; role: string }
  | { name: "shop_staff_deactivated" }
  | { name: "today_viewed" }
  | { name: "today_attention_acted"; kind: string }
  | { name: "quick_action_used"; action: string }
  | { name: "insights_viewed"; range: string }
  | { name: "insights_range_changed"; range: string }
  | { name: "insights_drilled"; metric: string }
  | { name: "insights_exported"; range: string }
  | { name: "insights_chart_opened"; chart: string }
  | { name: "pwa_install_prompted"; method: string }
  | { name: "pwa_installed" }
  | { name: "sw_update_applied" }
  | { name: "notif_permission_requested" }
  | { name: "notif_permission_result"; result: string }
  | { name: "notif_enabled" }
  | { name: "notif_disabled" }
  | { name: "notif_type_muted"; type: string }
  | { name: "notif_type_unmuted"; type: string }
  | { name: "notif_opened"; type: string; fallback: boolean }
  // 110 - the inbox. Kind and category only.
  | { name: "notif_inbox_opened"; surface: "panel" | "page" }
  | { name: "notif_inbox_item_opened"; type: string; category: string; fallback: boolean }
  // 120 - a toast said a notification arrived. Kind only: never its words or id.
  | { name: "notif_arrival_shown"; count: number; type: string }
  | { name: "notif_arrival_opened"; type: string }
  | { name: "notif_inbox_archived"; type: string; category: string }
  | { name: "notif_inbox_undo"; type: string; category: string }
  | { name: "notif_inbox_all_read" }
  | { name: "offline_entered" }
  | { name: "offline_recovered" }

const telemetry = createTelemetry<ShopAnalyticsEvent | ListEvent>({
  key: config.posthogKey(),
  host: config.posthogHost(),
  surface: "shop-web",
  enabled: config.telemetryEnabled(),
})

export const initTelemetry = () => {
  telemetry.init()
  // 103: every console list reports being shown and filtered (list id and mode only).
  setListEventSink(telemetry.track)
}
export const track = telemetry.track
export const reportError = telemetry.reportError
