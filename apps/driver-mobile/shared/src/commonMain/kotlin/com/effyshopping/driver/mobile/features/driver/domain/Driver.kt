package com.effyshopping.driver.mobile.features.driver.domain

import com.effyshopping.driver.mobile.core.map.GeoPoint

/** Platform-owned driver lifecycle. A disabled driver is refused (Principle IV). */
enum class DriverStatus { ACTIVE, DISABLED }

/** On/off duty - gates whether new work is assigned. */
enum class DutyStatus { ON_DUTY, OFF_DUTY }

data class Vehicle(val type: String?, val plate: String?)

/**
 * The platform's record of a driver - the authority on access. `zone` may be null
 * (a driver not yet assigned a zone is inert for assignment - research I2). Identity is displayed from
 * the record, never the token (Principle IV).
 */
data class Driver(
    val id: String,
    val name: String,
    val workEmail: String,
    val zone: String?,
    val hub: String?,
    val vehicle: Vehicle,
    val dutyStatus: DutyStatus,
    /** Today's check of the vehicle they hold, and its name for the check screen. */
    val vehicleCheck: VehicleCheckStatus = VehicleCheckStatus.NONE,
    val vehicleLabel: String? = null,
    /** The hub's street address, as staff typed it; null until set (pilot fix 12). */
    val hubAddress: String? = null,
    /** The hub's own point, independent of any run map. */
    val hubPoint: GeoPoint? = null,
    /** The avatar they chose (125); null until they have. */
    val avatar: String? = null,
) {
    /** What the shell greets them as - never a raw subject id. */
    val display: String get() = name.trim().ifBlank { workEmail }

    /** Where "Navigate to the hub" goes: its point, else its address; null when neither is set. */
    val hubDestination: String?
        get() = hubPoint?.let { "${it.lat},${it.lng}" } ?: hubAddress?.trim()?.takeIf { it.isNotEmpty() }
}
