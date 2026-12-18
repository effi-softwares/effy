package com.effyshopping.customer.mobile.features.checkout.presentation

/**
 * Checkout sentences the website says too. Pinned to `packages/shared-types/src/checkout-words.fixtures.json` (the
 * website's `ITEM_UNAVAILABLE_MESSAGE`); `checkout-words.test.ts` there and `CheckoutWordsTest` here fail if they differ.
 */
object CheckoutWords {
    /** 133: payment did not start because a line went off sale (marked unavailable, or its shop not selling today). */
    const val ITEM_UNAVAILABLE = "Some items in your cart changed while you were paying. Check your order, then pay again."
}
