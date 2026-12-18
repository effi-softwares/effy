package com.effyshopping.customer.mobile.features.checkout

/**
 * A copy of `packages/shared-types/src/delivery-day.fixtures.json`, embedded because `commonTest` cannot read a file outside the app. Do not edit by hand:
 * `packages/shared-types/src/delivery-day.test.ts` reads this file and fails if it differs. Change the source first, then copy it here.
 */
internal const val DELIVERY_DAY_FIXTURE = """
{
  "_comment": "133: the delivery-day words. delivery-day.test.ts and the customer app's DeliveryDayWordsTest.kt both read this file; change it only with the words.",
  "arrives": [
    {
      "now": "2026-12-17T09:40:00+11:00",
      "date": "2026-12-17",
      "expect": "Arrives today"
    },
    {
      "now": "2026-12-17T09:40:00+11:00",
      "date": "2026-12-18",
      "expect": "Arrives tomorrow"
    },
    {
      "now": "2026-12-17T09:40:00+11:00",
      "date": "2026-12-19",
      "expect": "Arrives Sat 19 Dec"
    },
    {
      "now": "2026-12-17T23:59:00+11:00",
      "date": "2026-12-18",
      "expect": "Arrives tomorrow"
    },
    {
      "now": "2026-12-17T13:30:00Z",
      "date": "2026-12-18",
      "expect": "Arrives today"
    },
    {
      "now": "2026-12-31T22:00:00+11:00",
      "date": "2027-01-01",
      "expect": "Arrives tomorrow"
    },
    {
      "now": "2026-12-31T22:00:00+11:00",
      "date": "2027-01-02",
      "expect": "Arrives Sat 2 Jan"
    },
    {
      "now": "2027-04-03T23:30:00+11:00",
      "date": "2027-04-04",
      "expect": "Arrives tomorrow"
    },
    {
      "now": "2027-04-04T01:30:00+11:00",
      "date": "2027-04-04",
      "expect": "Arrives today"
    },
    {
      "now": "2027-04-04T23:30:00+10:00",
      "date": "2027-04-05",
      "expect": "Arrives tomorrow"
    },
    {
      "now": "2026-10-03T23:30:00+10:00",
      "date": "2026-10-04",
      "expect": "Arrives tomorrow"
    },
    {
      "now": "2026-10-04T03:30:00+11:00",
      "date": "2026-10-04",
      "expect": "Arrives today"
    },
    {
      "now": "2026-10-04T03:30:00+11:00",
      "date": "2026-10-06",
      "expect": "Arrives Tue 6 Oct"
    }
  ],
  "countdown": [
    {
      "now": "2026-12-17T09:40:00+11:00",
      "cutoffAt": "2026-12-17T11:00:00+11:00",
      "expect": "Order within 1 h 20 m for today"
    },
    {
      "now": "2026-12-17T09:00:00+11:00",
      "cutoffAt": "2026-12-17T11:00:00+11:00",
      "expect": "Order within 2 h for today"
    },
    {
      "now": "2026-12-17T10:01:00+11:00",
      "cutoffAt": "2026-12-17T11:00:00+11:00",
      "expect": "Order within 59 m for today"
    },
    {
      "now": "2026-12-17T10:59:00+11:00",
      "cutoffAt": "2026-12-17T11:00:00+11:00",
      "expect": "Order within 1 m for today"
    },
    {
      "now": "2026-12-17T10:59:30+11:00",
      "cutoffAt": "2026-12-17T11:00:00+11:00",
      "expect": null
    },
    {
      "now": "2026-12-17T11:00:00+11:00",
      "cutoffAt": "2026-12-17T11:00:00+11:00",
      "expect": null
    },
    {
      "now": "2026-12-17T11:05:00+11:00",
      "cutoffAt": "2026-12-17T11:00:00+11:00",
      "expect": null
    },
    {
      "now": "2027-04-04T01:30:00+11:00",
      "cutoffAt": "2027-04-04T11:00:00+10:00",
      "expect": "Order within 10 h 30 m for today"
    }
  ],
  "courier": [
    {
      "estimate": "usually 3-5 business days",
      "expect": "Courier delivery - usually 3-5 business days"
    },
    {
      "estimate": "  2-4 business days ",
      "expect": "Courier delivery - 2-4 business days"
    }
  ],
  "day": [
    {
      "date": "2026-12-19",
      "expect": "Sat 19 Dec"
    },
    {
      "date": "2027-01-01",
      "expect": "Fri 1 Jan"
    }
  ]
}
"""
