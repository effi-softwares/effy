# Contracts: A Driver's Data When They Leave (131)

## Staff gateway - `fleet` service (admin only)

| Route | Body | Answer |
|---|---|---|
| `POST /fleet/v1/drivers/{driverId}/erase-personal` | `{ "confirm": "<driver's name>" }` | the driver profile; 409 `driver_not_offboarded`, 409 `erasure_held`, 409 `already_erased` |
| `POST /fleet/v1/drivers/{driverId}/erasure-hold` | `{ "reason": "…" }` | the profile; 409 `hold_exists`, 409 `driver_not_offboarded`, 422 reason |
| `DELETE /fleet/v1/drivers/{driverId}/erasure-hold` | - | the profile; 404 no open hold |

`POST /fleet/v1/drivers/{driverId}/status` (changed): `active` after personal erasure → 409 `driver_erased`.

## `AdminDriverProfile` (changed, `@effy/shared-types`)

```ts
retention: {
  leftOn: string | null;                 // yyyy-mm-dd
  personalEraseOn: string | null;        // leftOn + 90 days
  personalErasedAt: string | null;
  erasing: boolean;                      // database part done, sign-in or analytics still pending
  anonymiseOn: string | null;            // leftOn + 7 years
  anonymisedAt: string | null;
  hold: { reason: string; placedBy: string; placedAt: string } | null;
} | null                                 // null while the driver has not left
```
Erased fields come back `null` with `erased: true` on the profile; the screen writes "Erased".

## Words - `@effy/shared-types/driver-retention.ts` (Kotlin twin `DriverRetentionWords.kt`, fixtures pinned)

```ts
export const DRIVER_PERSONAL_DAYS = 90
export const DRIVER_WORK_YEARS = 7
export const DRIVER_PERSONAL_ITEMS = "your mobile number, emergency contact, licence details, notes, avatar, PIN, notifications and app usage data"
export const DRIVER_WORK_ITEMS = "your name, work email, start and leaving dates, hours, and the work you did"
export const DRIVER_RETENTION_SENTENCE =
  "Your personal details (" + DRIVER_PERSONAL_ITEMS + ") are kept for 90 days after you leave, then erased. " +
  "Your work record (" + DRIVER_WORK_ITEMS + ") is kept for 7 years after you leave, as employment law requires; " +
  "after that your work stays with the orders it belongs to, without your name."
```

In-app page "Your account and data":
1. **Your account** - "Effy made this account for your work. It can't be created or deleted in the app."
2. **After you leave** - `DRIVER_RETENTION_SENTENCE`.
3. **Removing your details sooner** - "Email hello@effyshopping.com from your work email and we'll erase your personal
   details once you've left."
4. Link: **Driver Privacy Notice**.

## Back-office words

- Profile line: "Personal details will be erased on 5 April 2027" · "Personal details erased on 5 April 2027" ·
  "Erasing… (sign-in and analytics still being removed)" · "Work record kept until 5 January 2034" · "Held: <reason> -
  <name>, <date>".
- Confirm dialog (early erasure): title "Erase <name>'s personal details?", body "Their mobile number, emergency contact,
  licence details, notes, avatar, PIN, notifications and app usage data are erased now. Their work record stays. This can't
  be undone.", type the driver's name to confirm.

## Email `staff-driver-data-hold` (email-kit, audience `back-office`)

To the operational mailbox. `{ driverName, reason, placedOn, years, link }`. Subject: "Driver data still held: <name>".
