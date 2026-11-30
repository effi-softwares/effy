package com.effyshopping.driver.mobile.app

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.key
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.viewModel

/**
 * Screens' ViewModels belong to who is signed in (124). They were kept by the activity under fixed names ("today",
 * "history", the sign-in form), so on a shared phone the next driver met the last one's screens, and their email.
 */
class ScopedStores : ViewModel() {
    private var current: Pair<String, ViewModelStoreOwner>? = null

    /** [who]'s own; anybody else's is cleared first. Survives a rotation, as the activity's does. */
    fun ownerFor(who: String): ViewModelStoreOwner {
        current?.let { (name, owner) -> if (name == who) return owner }
        clear()
        return object : ViewModelStoreOwner { override val viewModelStore = ViewModelStore() }.also { current = who to it }
    }

    private fun clear() {
        current?.second?.viewModelStore?.clear()
        current = null
    }

    override fun onCleared() = clear()
}

@Composable
internal fun ScopedTo(who: String, content: @Composable () -> Unit) {
    val stores = viewModel { ScopedStores() }
    val owner = stores.ownerFor(who)
    // `key`: what a screen remembers goes with them too.
    key(who) { CompositionLocalProvider(LocalViewModelStoreOwner provides owner) { content() } }
}
