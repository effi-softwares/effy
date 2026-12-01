package com.effyshopping.driver.mobile.features.avatar.domain

import com.effyshopping.mobile.kit.avatar.AVATARS
import com.effyshopping.mobile.kit.avatar.Avatar
import com.effyshopping.mobile.kit.avatar.knownAvatar

/**
 * Who a driver is shown as until they choose: the parcel box (`DRIVER_DEFAULT_AVATAR` in @effy/shared-types avatars.ts,
 * held to it by avatars.test.ts). Showing it is not choosing it - they are still asked. The list itself is mobile-kit's.
 */
const val DEFAULT_AVATAR = "a14"

/** The avatar to draw for [id], whatever it is. */
fun shownAvatar(id: String?): Avatar = knownAvatar(id) ?: AVATARS.first { it.id == DEFAULT_AVATAR }
