package com.effyshopping.driver.mobile.features.driver.domain

import com.effyshopping.driver.mobile.core.error.AppError

/**
 * The driver's record and duty control. Both go to `edge-api/driver` with the access-token
 * bearer. Implementations map wire DTOs to domain and never let a DTO escape; transport failures
 * surface as `AppError` (an `AppException`).
 */
interface DriverRepository {
    /** `GET /driver/v1/me` - the provisioned record. Throws Forbidden if absent/disabled. */
    suspend fun me(): Driver

    /** The record from the last successful [me], kept on the phone; null when there is none. */
    fun lastKnown(): Driver? = null

    /** `POST /driver/v1/duty` - the shift begins. Returns the resulting driver record (fresh duty state). */
    suspend fun startShift(changeId: String): Driver

    /**
     * The same route, ending the shift. Refused ([AppError.HoldingPackages]) while packages are in the driver's keeping, unless
     * [despiteHolding]: they have been told which, and end it anyway.
     */
    suspend fun endShift(changeId: String, despiteHolding: Boolean): Unit =
        throw UnsupportedOperationException("ending a shift not supported by this repository")

    /** `PUT /driver/v1/avatar` (125): the avatar they are shown as. Answers with the fresh record. */
    suspend fun chooseAvatar(avatar: String): Driver =
        throw UnsupportedOperationException("choosing an avatar not supported by this repository")

    /** `POST /driver/v1/vehicle-check`: today's check of the vehicle held. Answers OK or unsafe. */
    suspend fun submitVehicleCheck(changeId: String, answers: List<VehicleCheckAnswer>): VehicleCheckStatus =
        throw UnsupportedOperationException("vehicle check not supported by this repository")
}
