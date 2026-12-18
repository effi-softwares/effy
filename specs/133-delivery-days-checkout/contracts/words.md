# Contract: Delivery-day words (one list, one twin, one fixture file)

`packages/shared-types/src/delivery-day.ts` is the only place these words are written. The customer app's
`features/checkout/presentation/DeliveryDayWords.kt` mirrors it and is tested against
`packages/shared-types/src/delivery-day.fixtures.json` (as `effy-windows.fixtures.json` was). Emails and customer-web import
the TypeScript.

```ts
export const DELIVERY_DAY_WORDS = {
  today: "Arrives today",
  tomorrow: "Arrives tomorrow",
  on: "Arrives {day}",                         // {day} = "Fri 19 Dec"
  countdown: "Order within {time} for today",  // {time} = "1 h 20 m" | "20 m"
  chooseAnother: "Choose another day",
  courier: "Courier delivery - {estimate}",    // {estimate} = the setting, e.g. "usually 3-5 business days"
  acceptCourier: "Accept courier delivery",
  dayChanged: "Your delivery day has changed. Please check it before paying.",
  dayFull: "That day is now full. Please choose another day.",
  noDeliveryDay: "Sorry, there's no delivery day available right now.",
  changedTitle: "Your delivery day changed",   // notification title
} as const;

export function arrivesLine(date: string, now: Date): string;     // today / tomorrow / on, Effy's clock
export function shortDay(date: string): string;                   // "Fri 19 Dec" (en-AU, no year)
export function countdownLine(cutoffAt: string, now: Date): string | null;  // null at or after the cut-off
export function courierSentence(estimate: string): string;
```

Rules: "today"/"tomorrow" compare operating dates, never device dates; minutes round down; `{time}` is "H h M m" with
`M` zero-padded never, "M m" under an hour; a date in another year still prints without a year (≤ 30 days ahead).
`COVERAGE_REFUSAL_SENTENCE` is unchanged.

## Fixture file shape

```json
{
  "arrives": [{ "now": "2026-12-17T09:40:00+11:00", "date": "2026-12-17", "expect": "Arrives today" }, ...],
  "countdown": [{ "now": "2026-12-17T09:40:00+11:00", "cutoffAt": "2026-12-17T11:00:00+11:00", "expect": "Order within 1 h 20 m for today" }, ...],
  "courier": [{ "estimate": "usually 3-5 business days", "expect": "Courier delivery - usually 3-5 business days" }]
}
```

Cases required: today, tomorrow, a later day, 31 Dec → 1 Jan, the April and October DST Sundays, countdown 1 h 20 m,
59 m, 1 m, 0 (null), after the cut-off (null).

## `delivery-type.ts` after A

- Kept: `DELIVERY_TYPE_WORDS` (shops and drivers: "Effy driver" / "Courier"), `DELIVERED_BY_WORDS`.
- Rewritten: `courierLines(estimate)` → `[courierSentence(estimate)]`; `deliverySummary(order, now)` →
  `{ headline: arrivesLine(date) | courierSentence(estimate) }`.
- Deleted: `DeliveryPromise`, `DeliveryTypeReason`, `OrderDeliveryMoveDTO`, `CustomerCompensationDTO`, `compensationLine`,
  `movedLines`, `asapSentence`, `deliveryMethodWord`, `courierEstimateSentence` (→ `courierSentence`).
- Fixtures `delivery-type.fixtures.json` and the app's `DeliveryTypeWords.kt` follow.

## Deleted word sources

`effy-windows.ts` + `effy-windows.fixtures.json` + `effy-windows.test.ts`; from `delivery-window.ts`: `DeliveryWindow`,
`windowStateAt`, `formatDeliveryWindow`, `ArrivalPromise`, `ARRIVAL_UNCONFIRMED`, `distinctArrivals`, `formatArrival`,
`formatMoment` if unused (the file is deleted once `formatDeliveryDay` and the operating-date helper move to
`delivery-day.ts`); `delivery-window.fixtures.json`. App: `EffyWindowsView.kt`, `DeliveryWindowWords.kt`,
`DeliveryWindowText.kt` (A-31) and their tests and fixtures.
