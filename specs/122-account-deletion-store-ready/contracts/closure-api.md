# Contract: account closure (customer service, shared gateway)

**No new route.** Types in `@effy/shared-types/customer.ts`; the Kotlin contract is regenerated.

## GET /customer/v1/closure

Answers open, closing and barred customers.

```ts
interface ClosurePreviewDTO {
  blockers: ClosureBlockerDTO[]          // + clearsOn: string (YYYY-MM-DD, Effy's clock)
  erased: ErasedItemDTO[]                // { key, label }                       NEW
  retained: RetainedItemDTO[]            // { key, title, reason }               replaces RetainedCategoryDTO
  closesOn: string                       // today, YYYY-MM-DD                    NEW
  eraseOn: string                        // the date if requested now            replaces eraseAfterIfRequestedNow
  activeRequest: {
    closedOn: string
    eraseOn: string
    daysLeft: WireInt                    // 0 on the last day
    past: boolean                        // the date has passed
    canRestore: boolean                  // false when past or barred
  } | null
  givenName: string | null               // for "Welcome back, …"                NEW
  pointsHeld?: WireInt
  pointsValueAmount?: string
}
```

## POST /customer/v1/closure/challenge

`202 { maskedDestination }`. Sends the deletion email (R4).

| Refusal | When |
|---|---|
| 409 `closure-blocked` | an order is on its way; the client re-reads the preview |
| 409 `closure-requested` | already closing |
| 429 | too many codes |

## POST /customer/v1/closure `{ code }`

`200 { closedOn, eraseOn, maskedDestination }`

| Refusal | When | Code spent? |
|---|---|---|
| 409 `payment-in-progress` + `orderNumber` | a payment is going through | no (checked first; a race may spend it) |
| 409 `closure-blocked` | | no |
| 409 `closure-requested` | | no |
| 400 validation | wrong or expired code | - |
| 429 | | - |

After the commit, best effort: sign out everywhere, the `account-closed` email.

## POST /customer/v1/closure/restore

`200 { restoredAt }`, then the `account-restored` email. 409 `closure-final` (+ `eraseOn`), 409 nothing to restore, 403 barred.

## Website pages

| Path | Who | Board |
|---|---|---|
| `/delete-account` | public, static | 11 |
| `/account/privacy/delete` | open customer (`requireCustomer`) | 12, 13, 7 |
| `/account/restricted` | barred | 9 |
| `/account/restricted/delete` | barred: the same component | 12, 13 |
| `/account/restore` | closing, or past the date | 15, 8 |
| `/account-closed` | just closed (cookie) | 14 |

`/account/restore?` asks a signed-out visitor to sign in and comes back. None is an App Link path.

## Customer app screens

Review, what we keep (sheet), code, blocked: `features/account/presentation/deletion/`, hosted by the shell (open) or the root (barred).
Welcome back, restored, past, barred, closed: root, from `SessionState`.
