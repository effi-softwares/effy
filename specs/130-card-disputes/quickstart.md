# Quickstart: Card Disputes (130)

## Deploy (operator, dev)

1. `make db-up ENV=dev` - migration `20261216090000_payment_disputes.sql`.
2. `make apply ENV=dev` - the `DisputesOpened` alarm and the `stripe/livemode` parameter.
3. `make edge-deploy ENV=dev SERVICE=commerce` (webhook), then `SERVICE=orders`, `SERVICE=shop` (held shop refunds),
   and `SERVICE=admin` (the scheduled `disputeMail`, which sends every staff email and reminder within 5 minutes).
4. Push for back-office.
5. **Stripe dashboard (test mode)** › Developers › Webhooks › the dev endpoint › add events:
   `charge.dispute.created`, `charge.dispute.updated`, `charge.dispute.closed`, `charge.dispute.funds_withdrawn`,
   `charge.dispute.funds_reinstated`. Repeat for production in live mode when production exists.

## Walk (dev, test mode)

Disputes are made with the provider's test cards (`4000 0000 0000 0259` - disputed as fraudulent;
`4000 0000 0000 2685` - "product not received"; `4000 0000 0000 1976` - an inquiry (warning)).

1. **Opened**: pay a test order with `…0259`. Within 5 minutes: one email "Card dispute on order …, answer by …"; the alarm
   fires once; Orders › Disputes lists it "Needs an answer" with days left; the order page shows the notice; its activity
   log has "Card dispute opened".
2. **Redelivery**: resend the `charge.dispute.created` event from the provider's dashboard → still one dispute, one email.
3. **Refunds blocked**: on that order, try a back-office refund and a cancel → refused with the dispute sentence. As the
   shop's manager, refund an item → the shop sees it accepted; the dispute page lists it under Held refunds.
4. **Evidence**: "Open in Stripe" opens that dispute; submit winning evidence (`winning_evidence`) → "Under review", then
   "Won"; one outcome email; the held refund is sent and the customer is told of the refund.
5. **Lost**: a second order with `…0259`, submit `losing_evidence` → "Lost"; held refund stays; Send or Cancel it.
   A back-office refund now cannot exceed what the bank did not take back.
6. **Warning**: pay with `…1976` → "Warning (needs an answer)" with the warning email; refunds still allowed.
7. **Exports**: Orders › Exports › Disputes for the period → taken / returned rows on their days with fees.
8. **Reminders**: in a local database, set a dispute's `evidence_due_by` to now + 2 days 23 h and run `disputeMail`
   once → one 3-day email; run again → none.
9. **Boundaries**: the shop console and the customer apps show nothing about any of it.

## Tests

- `pnpm --filter @effy/edge-shared test` (gateway mapping, refunds hold/refuse, ceiling after loss).
- `pnpm --filter @effy/edge-commerce test` (webhook routing, order-proofing, once-only emails, reminders).
- Container tests: `disputes.container.test.ts` (migration, upsert, history, movements, held refunds), per the
  local-Postgres method in `cleanup-programme`.
- `pnpm --filter back-office test` (list, detail, tour, skeletons, live routes).
- `gateway-capacity.contract.test.ts` - staff gateway 246/300.
