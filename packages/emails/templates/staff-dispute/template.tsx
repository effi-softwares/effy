/** @jsxImportSource @email-kit/core */
import { defineEmail, If, url } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel } from "../_shared/kit"

/**
 * 130: a card dispute, told to the operational mailbox - when it opens (or as a warning), when its deadline nears, and
 * when it ends. The sentences differ by kind and are written once in `@effy/shared-types` (`disputeEmailWords`); this
 * lays them out. Names the order and the customer only: never a card, an email address, a phone or an address.
 */
export default defineEmail({
  id: "staff-dispute",
  purpose: "transactional",
  schema: z.object({
    subject: z.string().min(1).max(160),
    preheader: z.string().min(1).max(160),
    eyebrow: z.string().min(1).max(60),
    /** "$84.60" */
    amount: z.string().min(1).max(40),
    line: z.string().min(1).max(400),
    customerName: z.string().min(1).max(200).optional(),
    disputeUrl: z.string().meta(url),
  }),
  subject: (d) => d.subject,
  preheader: (d) => d.preheader,
  fixtures: {
    "default": {
      "subject": "Card dispute on order EFY-HVX2AE: $84.60, answer by Sat 3 Jan, 11:59 pm",
      "preheader": "The bank wants Effy's evidence. Open the dispute to answer it in Stripe.",
      "eyebrow": "Card dispute",
      "amount": "$84.60",
      "line": "The customer's bank disputed $84.60 on order EFY-HVX2AE. Reason: Says the order didn't arrive. Answer by Sat 3 Jan, 11:59 pm.",
      "customerName": "Priya Shah",
      "disputeUrl": "https://back-office.dev.effyshopping.com/orders/disputes/7d1f2c9a-0000-4000-8000-000000000000"
    },
    "no-order": {
      "subject": "Card dispute on a payment with no order: $12.00",
      "preheader": "The bank wants Effy's evidence. Open the dispute to answer it in Stripe.",
      "eyebrow": "Card dispute",
      "amount": "$12.00",
      "line": "The customer's bank disputed $12.00 on a payment with no order. Reason: Other.",
      "disputeUrl": "https://back-office.dev.effyshopping.com/orders/disputes/7d1f2c9a-0000-4000-8000-000000000000"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="ink" right={t("right")} eyebrow={data.eyebrow} fact={data.amount} line={data.line} href={data.disputeUrl} cta={t("cta")} />
      <Gap h={28} />
      <If when={data.customerName}>{(name) => <P>{t("customer", { name })}</P>}</If>
      <P tone="mutedInk" top={12}>
        {t("how")}
      </P>
      <Foot
        help={t("help", { email: sender.supportEmail })}
        why={t("why", { product: sender.productName })}
        sender={sender.productName}
        address={sender.postalAddress}
      />
    </>
  ),
})
