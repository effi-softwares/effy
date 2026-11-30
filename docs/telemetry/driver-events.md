# Driver analytics taxonomy (050)

The shared, typed event names for the driver app's hub-and-spoke workflow (Principle VII).
**driver-mobile** emits these; there is no driver web surface. This doc is the single source so a
later surface (or a change to the workflow) cannot silently diverge on names - the app's
`sealed class AnalyticsEvent` mirrors it and a `commonTest` drift check asserts the app's names ⊆ this
set (research R8).

**No PII, and a tight rule.** These events describe an employee moving a real customer's order through
the network, so props carry **ids and low-cardinality enums only** - never a customer name, address,
phone, order total, or any payment/proof-image field. The driver is associated by the auth **subject
id** alone. `orderNumber` is deliberately **absent** (a customer-facing reference).

## The workflow

| Event | Props | Emitted when |
|---|---|---|
| `driver_duty_toggled` | `{ on }` | The driver goes on/off duty |
| `phone_signed_in` | `{ method }` | A driver signed in on an Effy phone (124); `pin` or `email_code` |
| `phone_handed_over` | `{ reason, dropped }` | An Effy phone was handed over (124); `dropped` counts work a removed phone could not send |
| `phone_handover_blocked` | `{ waiting }` | A hand-over waited: work was still to be sent (124) |
| `collection_run_opened` | `{ runId }` | A collection run is opened |
| `shop_stop_collected` | `{ runId }` | All assigned packages at a shop stop are collected |
| `hub_checked_in` | `{ runId }` | Collected packages are checked in at the hub (same-day/standard split shown) |
| `delivery_run_opened` | `{ runId }` | A same-day delivery run is opened |
| `drop_completed` | `{ proof }` | A drop is completed (`proof`: `photo` \| `signature` \| `contactless`). ⚠ 064 removed `delivery_code` - no delivery code exists on the platform to check one against (FR-003), and `contactless` now carries a photograph (FR-002). |
| `proof_upload_failed` | `{ reason }` | A proof image could not be uploaded, so the drop was NOT completed (FR-006). ⚠ Client-only by necessity: the bytes go straight to S3 against a presigned url and never reach a Lambda, so a failed upload is invisible to the backend. |
| `driver_manifest_opened` | `{ surface, hasCold, lineCount }` | A driver opened a package's item list (065). `surface`: `pickup` \| `drop`. ⚠ No item names and no order reference. ⚠ Declared, not emitted - like the other driver-workflow events, nothing fires it until an analytics driver is wired through the ViewModels. |

> Adding an event means adding it to the app's `AnalyticsEvent` sealed class **and** this table
> **first** (typed), never inlining a string at the call site. Cross-surface events
> (`screen_viewed`, the push events) live in [platform-events.md](platform-events.md).
