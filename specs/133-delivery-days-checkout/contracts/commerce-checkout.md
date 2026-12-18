# Contract: Checkout quote, intent and the customer's order (commerce, shared gateway)

Types live in `packages/shared-types/src/delivery.ts` / `delivery-fee.ts` / `delivery-day.ts`; the customer app's
`contract/CommerceDto.kt` + `commerce-schema.json` are regenerated (`pnpm --filter @effy/shared-types commerce-contract:gen`)
and `commerce-contract:check` must pass. Dates are `yyyy-mm-dd` on Effy's clock; instants are ISO with the operating
offset (`operatingStamp`). Money is a 2-dp decimal string.

## `POST /commerce/v1/checkout/quote`

Request: unchanged (`addressId` or `postcode`, the cart is the server's).

```ts
interface DeliveryQuoteDTO {
  postcode: string;
  serviced: boolean;
  coverage: CoverageKind;                 // "effy" | "courier" | "none" - now always present
  expiresAt: string;                      // "" when not serviced
  points?: CheckoutPointsDTO;
  freeDeliveryRemainingAmount?: string | null;
  effy?: EffyDaysDTO;                     // exactly when coverage = "effy"
  courier?: CourierQuoteDTO;              // exactly when coverage = "courier"
  /** Exactly when coverage = "none": why. Customers see COVERAGE_REFUSAL_SENTENCE, or NO_DELIVERY_DAY_SENTENCE. */
  refusal?: "address_not_covered" | "no_delivery_day";
}

interface EffyDaysDTO {
  nextDay: string;                        // F1's next delivery day
  /** Present only while nextDay is today: the cut-off instant, for "Order within 1 h 20 m for today". */
  cutoffAt: string | null;
  /** Open, not-full days from nextDay to today + daysAhead, ascending; always contains nextDay. */
  choosableDays: string[];
  /** One fee: the same for every day (FR-010). */
  fee: DeliveryFeeDTO;
}

interface CourierQuoteDTO {
  estimate: string;                       // the setting's words; printed through courierSentence()
  fee: DeliveryFeeDTO;                    // ONE line, kind "courier"
}
```

Removed: `effyWindows`, `EffyWindowsDTO`, `EffyDayDTO`, `EffyWindowDTO`, `EffyAsapDTO`, `EffyDayClosedReason`,
`CourierQuoteDTO.reason` / `CourierQuoteReason`, `DELIVERY_WINDOW_WORDS`. No package, warehouse or parcel count anywhere.

### `DeliveryFeeDTO` lines

`DeliveryFeeLineKind = "delivery" | "small_order" | "free_delivery" | "courier"` - `window_surcharge` removed, `courier`
added ("Courier delivery"). Labels stay in `DELIVERY_FEE_LINE_LABEL`. A courier fee is exactly one `courier` line (plus
`free_delivery` when its plan's free-over applies).

## `POST /commerce/v1/checkout/intent`

```ts
interface CheckoutIntentRequest {
  addressId: string;
  billingAddressId: string;
  deliveryType: "effy" | "courier";       // what the client showed
  deliveryDate?: string;                  // required for effy: the day shown / chosen
  deliveryChoice?: "next" | "chosen";     // required for effy
  courierAccepted?: true;                 // required for courier
  shownDeliveryAmount: string;            // the fee total shown
  shownLines: ShownLine[];                // product, size, quantity, unit price (114, kept)
  expectedDiscount?: string;
  pointsToUse: number;
  deliveryInstructions: { handover: ...; note: ... };
  wantsProviderMethodList?: boolean;
}
```

Removed: `deliveryWindow`, `deliveryPromise`. Response: unchanged except `slotHeldUntil` is removed and
`delivery: { type, date?, estimate? }` is added (what was sold).

### Refusals (409 problem, nothing written, body `{ code, quote }` with a fresh quote)

| `code` | When (checked in this order) |
|--------|------------------------------|
| `item_unavailable` (was `stock_changed`) | `shownLines` differ from what can be sold now - a product/size made unavailable, its warehouse paused or closed today, or a price change |
| `address_not_covered` | coverage `none` (existing problem; the one sentence) |
| `delivery_type_changed` | `deliveryType` ≠ the coverage now |
| `courier_not_accepted` | courier without `courierAccepted: true` |
| `no_delivery_day` | F1 finds no day within the horizon |
| `delivery_day_changed` | `next`: `deliveryDate` ≠ F1's next day now. `chosen`: the day is closed, out of range or before the next day |
| `delivery_fee_changed` | `shownDeliveryAmount` ≠ the fee now (existing) |
| `promotions_changed` | existing |
| `day_full` | under the day lock, the day's load ≥ the limit (the last check before the provider) |

A review customer's order (129) skips the day lock and count but still carries a `delivery_date` from F1.

## Customer order DTOs (`GET /commerce/v1/orders`, `/orders/{id}`)

```ts
interface OrderDeliveryDTO {
  type: "effy" | "courier";
  date: string | null;                    // effy: the delivery day; courier: null
  courierEstimate: string | null;         // courier: the words sold
}
```

Removed from customer contracts: `arrivalEstimates`, `promise`, `asapEstimate`, `moved` / `OrderDeliveryMoveDTO`,
`compensation`, `courierCollection`, `tracking` per consignment (B-09 adds "sent by courier" + link later). The order
summary line is `deliverySummary(order, now)` (contracts/words.md).

## Customer-web and app behaviour (FR-020)

- Delivery step: Effy → `arrivesLine(nextDay)`; when `cutoffAt` is set and in the future, `countdownLine(cutoffAt, now)`
  ticking each minute (a client clock, no polling of the server) and switching to a fresh quote at zero; "Choose another
  day" opens the choosable days (web: a popover calendar inside the step; app: `EffySheet`). Courier → `courierSentence`,
  the one fee line, an "Accept courier delivery" control that enables Pay. None → the refusal sentence (or the no-day
  sentence).
- The skeleton of the step is drawn from the loaded step's own containers (`CheckoutSkeleton` / `EffySkeletonText`).
- On any 409 above, the step re-renders from the body's `quote` with a one-line toast explaining the change
  (`DELIVERY_DAY_WORDS.dayChanged` / `dayFull` / existing fee and type words).
