package com.effyshopping.customer.mobile.features.avatar.domain

import com.effyshopping.mobile.kit.avatar.AVATARS
import com.effyshopping.mobile.kit.avatar.Avatar
import com.effyshopping.mobile.kit.avatar.knownAvatar

/**
 * Who a customer is shown as until they choose: the paper shopping bag (`CUSTOMER_DEFAULT_AVATAR` in @effy/shared-types
 * avatars.ts, held to it by avatars.test.ts) - on the list like every other, and never stored until chosen. The list itself is
 * mobile-kit's, the same one the driver app offers.
 */
const val DEFAULT_AVATAR = "u01"

/** The avatar to draw for [id], whatever it is. */
fun shownAvatar(id: String?): Avatar = knownAvatar(id) ?: AVATARS.first { it.id == DEFAULT_AVATAR }
