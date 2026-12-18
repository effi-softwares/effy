package com.effyshopping.customer.mobile.features.checkout

/**
 * A copy of `packages/shared-types/src/delivery-type.fixtures.json`, embedded because `commonTest` cannot read a file outside the app. Do not edit by hand:
 * `packages/shared-types/src/delivery-type.test.ts` reads this file and fails if it differs. Change the source first, then copy it here.
 */
internal const val DELIVERY_TYPE_FIXTURE = """
{
  "_comment": "133 - shared by packages/shared-types (TypeScript: deliverySummary) and customer-mobile (Kotlin: deliverySummary). `input` is an order's `delivery`; `expect` is what every customer surface prints at `now`. A case that passes in one and fails in the other is the defect this file exists to catch.",
  "words": {
    "effy": "Delivered by Effy",
    "courier": "Courier delivery"
  },
  "shopWords": {
    "effy_driver": "Effy driver",
    "courier": "Courier"
  },
  "cases": [
    {
      "name": "a courier order: the estimate, said as an estimate, never a day",
      "now": "2026-12-17T09:00:00+11:00",
      "input": {
        "delivery": {
          "type": "courier",
          "date": null,
          "courierEstimate": "usually 3-5 business days"
        }
      },
      "expect": {
        "heading": "Courier delivery",
        "lines": [
          "Courier delivery - usually 3-5 business days"
        ]
      }
    },
    {
      "name": "an Effy order for today",
      "now": "2026-12-17T09:00:00+11:00",
      "input": {
        "delivery": {
          "type": "effy",
          "date": "2026-12-17",
          "courierEstimate": null
        }
      },
      "expect": {
        "heading": "Delivered by Effy",
        "lines": [
          "Arrives today"
        ]
      }
    },
    {
      "name": "an Effy order for tomorrow",
      "now": "2026-12-17T23:30:00+11:00",
      "input": {
        "delivery": {
          "type": "effy",
          "date": "2026-12-18",
          "courierEstimate": null
        }
      },
      "expect": {
        "heading": "Delivered by Effy",
        "lines": [
          "Arrives tomorrow"
        ]
      }
    },
    {
      "name": "an Effy order on a later day",
      "now": "2026-12-17T09:00:00+11:00",
      "input": {
        "delivery": {
          "type": "effy",
          "date": "2026-12-22",
          "courierEstimate": null
        }
      },
      "expect": {
        "heading": "Delivered by Effy",
        "lines": [
          "Arrives Tue 22 Dec"
        ]
      }
    },
    {
      "name": "the day is Effy's, not the device's: 00:30 on the 18th in Melbourne",
      "now": "2026-12-17T13:30:00Z",
      "input": {
        "delivery": {
          "type": "effy",
          "date": "2026-12-18",
          "courierEstimate": null
        }
      },
      "expect": {
        "heading": "Delivered by Effy",
        "lines": [
          "Arrives today"
        ]
      }
    }
  ]
}
"""
