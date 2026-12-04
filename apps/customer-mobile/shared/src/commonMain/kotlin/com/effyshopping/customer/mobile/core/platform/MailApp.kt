package com.effyshopping.customer.mobile.core.platform

import androidx.compose.runtime.Composable

/**
 * Opens the phone's mail app on its inbox - "Open Mail" beside an emailed code - or null where there is none to open, so
 * the button is not offered. Android: the app that handles the email category; iOS: Mail.
 */
@Composable
expect fun rememberOpenMailApp(): (() -> Unit)?
