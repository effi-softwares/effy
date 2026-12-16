# Webhook and email contracts: Card Disputes (130)

## Provider events handled (`POST /commerce/v1/stripe/webhook`)

| Event | Effect (one transaction, after the `stripe_event` insert) |
|---|---|
| `charge.dispute.created` | upsert dispute; history row; movements; if first sight → claim `opened_emailed_at` |
| `charge.dispute.updated` | upsert if newer; history row on change |
| `charge.dispute.closed` | upsert if newer (ended); claim `outcome_emailed_at`; if won/warning closed/prevented → held refunds to `submitting` |
| `charge.dispute.funds_withdrawn` | upsert; movements |
| `charge.dispute.funds_reinstated` | upsert; movements |

After commit (best-effort, never throws): emails claimed in the transaction, `DisputesOpened` metric, `announce` `disputes`
to ops, `submitRecorded` for released refunds. Unknown `livemode` for the environment → `ignored`, logged.

`WebhookEvent` gains:

```ts
dispute?: {
  id: string; paymentIntentId: string; amountCents: number; currency: string; reason: string;
  status: DisputeStatus; dueBy: string | null; evidenceSubmitted: boolean; livemode: boolean; createdAt: string;
  eventCreatedAt: string;
  movements: { id: string; amountCents: number; feeCents: number; currency: string; createdAt: string }[];
};
```

## Email `staff-dispute` (email-kit, audience `back-office`)

To: the operational mailbox (SSM `ses/reply_to_internal`). Data:

```ts
{ kind: "opened" | "warning" | "reminder" | "outcome";
  orderNumber: string | null; customerName: string | null;
  amount: string; currency: string; reasonWords: string; statusWords: string;
  dueBy: string | null;             // already formatted on Effy's clock: "Sat 3 Jan, 11:59 pm"
  daysLeft: number | null; link: string }   // back-office dispute page
```

Subjects:
- opened: `Card dispute on order EF-10482: $84.60, answer by 3 January`
- warning: `Card dispute warning on order EF-10482: $84.60`
- reminder: `Card dispute on order EF-10482: 1 day left to answer`
- outcome: `Card dispute on order EF-10482: won` (or `lost`, `warning closed`, `prevented`)

Never: card number fragments, the customer's email, phone or address.

## Alarm

`DisputesOpened` (commerce namespace) ≥ 1 in 5 min → alerts topic. Declared in `infra/envs/<env>/commerce-alarms.tf`.
