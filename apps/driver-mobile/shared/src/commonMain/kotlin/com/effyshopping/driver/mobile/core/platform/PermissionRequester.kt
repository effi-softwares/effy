package com.effyshopping.driver.mobile.core.platform

import androidx.compose.runtime.Composable

/**
 * Request the app's core OS permissions - location, notifications, camera. Returns a
 * launch lambda; [onDone] fires once the OS prompts have been answered (whatever the outcome - priming
 * never blocks on a grant). `expect/actual` because each platform requests permissions differently.
 */
@Composable
expect fun rememberCorePermissionRequester(onDone: () -> Unit): () -> Unit

/** The camera alone, for a screen that needs it before sign-in (124: scanning an Effy phone's code). Answered at once if it was. */
@Composable
expect fun rememberCameraPermissionRequester(onDone: () -> Unit): () -> Unit
