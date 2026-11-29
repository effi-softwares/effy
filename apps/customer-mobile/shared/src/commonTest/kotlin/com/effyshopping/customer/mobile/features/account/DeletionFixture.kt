package com.effyshopping.customer.mobile.features.account

/**
 * A copy of packages/shared-types/src/account-deletion.fixtures.json. `account-deletion.test.ts` fails when they differ:
 * change the JSON first, then paste it here.
 */
val DELETION_FIXTURES: String = """
{
  "dates": [
    {
      "date": "2026-12-29",
      "reference": "2026-11-29",
      "words": "29 December"
    },
    {
      "date": "2027-01-05",
      "reference": "2026-12-06",
      "words": "5 January 2027"
    },
    {
      "date": "2027-02-01",
      "reference": "2027-01-02",
      "words": "1 February"
    },
    {
      "date": "soon",
      "reference": "2026-11-29",
      "words": "soon"
    }
  ],
  "timelines": [
    {
      "name": "review 2026-11-29",
      "stage": "review",
      "closesOn": "2026-11-29",
      "eraseOn": "2026-12-29",
      "steps": [
        {
          "state": "now",
          "when": "29 November"
        },
        {
          "state": "later",
          "when": "Until 29 December"
        },
        {
          "state": "later",
          "when": "29 December"
        }
      ]
    },
    {
      "name": "closed 2026-11-29",
      "stage": "closed",
      "closesOn": "2026-11-29",
      "eraseOn": "2026-12-29",
      "steps": [
        {
          "state": "done",
          "when": "29 November"
        },
        {
          "state": "now",
          "when": "Until 29 December"
        },
        {
          "state": "later",
          "when": "29 December"
        }
      ]
    },
    {
      "name": "review 2026-12-06",
      "stage": "review",
      "closesOn": "2026-12-06",
      "eraseOn": "2027-01-05",
      "steps": [
        {
          "state": "now",
          "when": "6 December"
        },
        {
          "state": "later",
          "when": "Until 5 January 2027"
        },
        {
          "state": "later",
          "when": "5 January 2027"
        }
      ]
    },
    {
      "name": "closed 2026-12-06",
      "stage": "closed",
      "closesOn": "2026-12-06",
      "eraseOn": "2027-01-05",
      "steps": [
        {
          "state": "done",
          "when": "6 December"
        },
        {
          "state": "now",
          "when": "Until 5 January 2027"
        },
        {
          "state": "later",
          "when": "5 January 2027"
        }
      ]
    }
  ],
  "words": [
    {
      "days": 30,
      "words": "days left to restore it",
      "spoken": "30 days left to restore it."
    },
    {
      "days": 23,
      "words": "days left to restore it",
      "spoken": "23 days left to restore it."
    },
    {
      "days": 1,
      "words": "day left to restore it",
      "spoken": "1 day left to restore it."
    },
    {
      "days": 0,
      "words": "Today is the last day to restore it",
      "spoken": "Today is the last day to restore it."
    }
  ],
  "reviewText": [
    [
      "Your account closes",
      "You're signed out everywhere. Notifications stop."
    ],
    [
      "You can change your mind",
      "Sign in to restore everything."
    ],
    [
      "Erased for good",
      "This can't be undone."
    ]
  ],
  "closedText": [
    [
      "Your account closed",
      "You're signed out everywhere."
    ],
    [
      "You can change your mind",
      "Sign in to restore everything."
    ],
    [
      "Erased for good",
      "This can't be undone."
    ]
  ]
}
"""
