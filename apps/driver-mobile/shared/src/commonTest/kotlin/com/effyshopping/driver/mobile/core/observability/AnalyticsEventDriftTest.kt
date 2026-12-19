package com.effyshopping.driver.mobile.core.observability

import kotlin.test.Test
import kotlin.test.assertTrue

/**
 * The taxonomy drift check. Every event driver-mobile can emit must have a name
 * in the documented taxonomy (docs/telemetry/{driver,platform}-events.md). Fails loudly, naming the
 * offender.
 */
class AnalyticsEventDriftTest {

    private val documented = setOf(
        "screen_viewed",
        "push_permission_prompted",
        "push_permission_granted",
        "push_permission_denied",
        "notification_opened",
        "driver_duty_toggled",
        "route_opened",
        "pickup_completed",
        "drop_delivered",
        "drop_failed",
        "location_permission",
    )

    private val allEvents: List<AnalyticsEvent> = listOf(
        AnalyticsEvent.ScreenViewed("today"),
        AnalyticsEvent.DutyToggled(true),
        AnalyticsEvent.RouteOpened("r1"),
        AnalyticsEvent.PickupCompleted(1),
        AnalyticsEvent.DropDelivered("photo"),
        AnalyticsEvent.DropFailed("nobody_home"),
        AnalyticsEvent.LocationPermission(true),
        AnalyticsEvent.PushPermissionPrompted,
        AnalyticsEvent.PushPermissionGranted,
        AnalyticsEvent.PushPermissionDenied,
        AnalyticsEvent.NotificationOpened("route_assigned"),
    )

    @Test
    fun every_emitted_event_name_is_documented() {
        for (e in allEvents) {
            assertTrue(
                e.name in documented,
                "AnalyticsEvent '${e.name}' is not in the documented taxonomy - add it to docs/telemetry.",
            )
        }
    }

    @Test
    fun no_prop_value_looks_like_pii() {
        for (e in allEvents) {
            for ((k, v) in e.props) {
                assertTrue('@' !in v, "prop '$k' on '${e.name}' looks like an email - no PII (Principle VII)")
            }
        }
    }
}
