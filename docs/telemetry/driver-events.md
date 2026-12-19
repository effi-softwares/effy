# Driver analytics taxonomy (050)

The shared, typed event names for the driver app's route workflow (135, Principle VII).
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
| `route_opened` | `{ routeId }` | The driver opened their route (135) |
| `pickup_completed` | `{ missing }` | A pickup at a warehouse was done; `missing` counts bags declared not found or damaged |
| `drop_delivered` | `{ proof }` | A drop was delivered (`proof`: `photo` \| `signature` \| `contactless`) |
| `drop_failed` | `{ reason }` | A drop was not delivered (`reason`: `nobody_home` \| `wrong_address` \| `customer_refused` \| `access_blocked` \| `other`) |
| `location_permission` | `{ granted }` | The driver answered the location prompt (on duty only; never the location itself) |
| `proof_upload_failed` | `{ reason }` | A proof image could not be uploaded, so the drop was NOT completed (FR-006). ⚠ Client-only by necessity: the bytes go straight to S3 against a presigned url and never reach a Lambda, so a failed upload is invisible to the backend. |

> Adding an event means adding it to the app's `AnalyticsEvent` sealed class **and** this table
> **first** (typed), never inlining a string at the call site. Cross-surface events
> (`screen_viewed`, the push events) live in [platform-events.md](platform-events.md).
