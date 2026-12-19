package com.effyshopping.driver.mobile.core.scan

import com.effyshopping.driver.mobile.contract.HandoverMethod
import com.effyshopping.driver.mobile.contract.ParcelHandover

/** The wire's word for a hand-over method. */
internal fun HandMethod.toWire(): HandoverMethod = when (this) {
    HandMethod.SCAN -> HandoverMethod.Scan
    HandMethod.TYPED -> HandoverMethod.Typed
    HandMethod.MANUAL -> HandoverMethod.Manual
}

/** Bags named by their label code, each with how it was handed over; null when there are none. */
internal fun List<HandedOver>.toWire(): List<ParcelHandover>? =
    takeIf { it.isNotEmpty() }?.map { ParcelHandover(method = it.method.toWire(), parcelCode = it.code) }
