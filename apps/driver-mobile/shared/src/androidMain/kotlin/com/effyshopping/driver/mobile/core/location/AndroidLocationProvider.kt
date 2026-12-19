package com.effyshopping.driver.mobile.core.location

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.CancellationSignal
import com.effyshopping.driver.mobile.features.route.domain.LocationFix
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume
import kotlin.time.Instant

/**
 * The phone's location through the platform location manager (no Play services dependency). The freshest last-known fix
 * when it is recent; otherwise one current fix, waited for at most five seconds.
 */
class AndroidLocationProvider(private val context: Context) : LocationProvider {
    private val manager: LocationManager? get() = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager

    override fun allowed(): Boolean =
        context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            context.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

    @SuppressLint("MissingPermission")
    override suspend fun current(): LocationFix? {
        if (!allowed()) return null
        val lm = manager ?: return null
        val providers = runCatching { lm.getProviders(true) }.getOrDefault(emptyList())
        val last = providers.mapNotNull { runCatching { lm.getLastKnownLocation(it) }.getOrNull() }.maxByOrNull { it.time }
        if (last != null && System.currentTimeMillis() - last.time < FRESH_MS) return last.toFix()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val provider = when {
                LocationManager.GPS_PROVIDER in providers -> LocationManager.GPS_PROVIDER
                LocationManager.NETWORK_PROVIDER in providers -> LocationManager.NETWORK_PROVIDER
                else -> null
            }
            if (provider != null) {
                val now = withTimeoutOrNull(5_000) {
                    suspendCancellableCoroutine<Location?> { cont ->
                        val signal = CancellationSignal()
                        cont.invokeOnCancellation { signal.cancel() }
                        runCatching {
                            lm.getCurrentLocation(provider, signal, context.mainExecutor) { loc -> if (cont.isActive) cont.resume(loc) }
                        }.onFailure { if (cont.isActive) cont.resume(null) }
                    }
                }
                if (now != null) return now.toFix()
            }
        }
        return last?.toFix()
    }

    private fun Location.toFix() = LocationFix(
        lat = latitude,
        lng = longitude,
        accuracyM = if (hasAccuracy()) accuracy.toLong() else null,
        atIso = Instant.fromEpochMilliseconds(time).toString(),
    )

    private companion object {
        const val FRESH_MS = 120_000L
    }
}
