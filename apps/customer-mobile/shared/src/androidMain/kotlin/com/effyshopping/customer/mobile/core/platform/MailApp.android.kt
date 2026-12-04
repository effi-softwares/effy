package com.effyshopping.customer.mobile.core.platform

import android.content.Intent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext

@Composable
actual fun rememberOpenMailApp(): (() -> Unit)? {
    val context = LocalContext.current
    return remember(context) {
        val inbox = Intent.makeMainSelectorActivity(Intent.ACTION_MAIN, Intent.CATEGORY_APP_EMAIL)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (inbox.resolveActivity(context.packageManager) == null) null else ({ runCatching { context.startActivity(inbox) } })
    }
}
