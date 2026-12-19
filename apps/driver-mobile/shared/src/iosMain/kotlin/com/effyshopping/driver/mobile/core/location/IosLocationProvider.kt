package com.effyshopping.driver.mobile.core.location

import com.effyshopping.driver.mobile.features.route.domain.LocationFix
import kotlinx.cinterop.ExperimentalForeignApi
import kotlinx.cinterop.useContents
import platform.CoreLocation.CLLocationManager
import platform.CoreLocation.kCLAuthorizationStatusAuthorizedAlways
import platform.CoreLocation.kCLAuthorizationStatusAuthorizedWhenInUse
import platform.CoreLocation.kCLAuthorizationStatusNotDetermined
import platform.CoreLocation.kCLLocationAccuracyHundredMeters
import platform.Foundation.timeIntervalSince1970
import kotlin.time.Instant

/**
 * The phone's location through Core Location, "while using the app" only (Info.plist says why). The first ask raises the
 * system prompt; after that the manager keeps its last fix fresh while it updates.
 */
@OptIn(ExperimentalForeignApi::class)
class IosLocationProvider : LocationProvider {
    private val manager = CLLocationManager().apply { desiredAccuracy = kCLLocationAccuracyHundredMeters }
    private var updating = false

    override fun allowed(): Boolean {
        val status = manager.authorizationStatus
        return status == kCLAuthorizationStatusAuthorizedWhenInUse || status == kCLAuthorizationStatusAuthorizedAlways
    }

    override suspend fun current(): LocationFix? {
        if (manager.authorizationStatus == kCLAuthorizationStatusNotDetermined) {
            manager.requestWhenInUseAuthorization()
            return null
        }
        if (!allowed()) return null
        if (!updating) {
            manager.startUpdatingLocation()
            updating = true
        }
        val loc = manager.location ?: return null
        val (lat, lng) = loc.coordinate.useContents { latitude to longitude }
        val millis = (loc.timestamp.timeIntervalSince1970 * 1000).toLong()
        return LocationFix(
            lat = lat,
            lng = lng,
            accuracyM = loc.horizontalAccuracy.takeIf { it >= 0 }?.toLong(),
            atIso = Instant.fromEpochMilliseconds(millis).toString(),
        )
    }
}
