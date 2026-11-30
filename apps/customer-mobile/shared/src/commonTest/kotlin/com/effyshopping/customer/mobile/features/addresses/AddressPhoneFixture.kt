package com.effyshopping.customer.mobile.features.addresses

/**
 * A copy of `packages/shared-types/src/address-phone.fixtures.json`, embedded because `commonTest` cannot read a file
 * outside the app. Do not edit by hand: `packages/shared-types/src/address-phone.test.ts` reads this file and fails if
 * it differs. Change the source first, then copy it here.
 */
internal const val ADDRESS_PHONE_FIXTURE = """
{
  "code": "phone_required",
  "words": {
    "label": "Phone",
    "hint": "Your driver calls this number if they can't find you.",
    "missing": "Enter a phone number so your driver can reach you.",
    "invalid": "Enter a phone number, like 0412 345 678.",
    "needed": "Add a phone number to this address so your driver can reach you.",
    "add": "Add phone number",
    "short": "Phone number needed"
  },
  "cases": [
    { "input": null, "problem": "missing" },
    { "input": "", "problem": "missing" },
    { "input": "   ", "problem": "missing" },
    { "input": "0412345678", "problem": null },
    { "input": "0412 345 678", "problem": null },
    { "input": " 0412-345-678 ", "problem": null },
    { "input": "(03) 9123 4567", "problem": null },
    { "input": "02 9876 5432", "problem": null },
    { "input": "07.3123.4567", "problem": null },
    { "input": "08 8123 4567", "problem": null },
    { "input": "+61412345678", "problem": null },
    { "input": "+61 412 345 678", "problem": null },
    { "input": "+61 3 9123 4567", "problem": null },
    { "input": "+44 20 7946 0958", "problem": null },
    { "input": "+1 415 555 2671", "problem": null },
    { "input": "+94 77 123 4567", "problem": null },
    { "input": "412345678", "problem": "invalid" },
    { "input": "041234567", "problem": "invalid" },
    { "input": "04123456789", "problem": "invalid" },
    { "input": "0512345678", "problem": "invalid" },
    { "input": "1300 123 456", "problem": "invalid" },
    { "input": "+610412345678", "problem": "invalid" },
    { "input": "+61 512 345 678", "problem": "invalid" },
    { "input": "+0412345678", "problem": "invalid" },
    { "input": "+1234567", "problem": "invalid" },
    { "input": "+1234567890123456", "problem": "invalid" },
    { "input": "0412 345 67x", "problem": "invalid" },
    { "input": "call me", "problem": "invalid" },
    { "input": "0412345678 or 0398765432", "problem": "invalid" }
  ]
}
"""
