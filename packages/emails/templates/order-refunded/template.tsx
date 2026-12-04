/** @jsxImportSource @email-kit/core */
import { defineEmail, formatted, url } from "@email-kit/core"
import { z } from "zod"

import { Detail, Foot, Gap, P, Panel } from "../_shared/kit"

/** Pilot fixes 19-22: money went back to the customer. Never a shop, a parcel or a driver. */
export default defineEmail({
  id: "order-refunded",
  purpose: "transactional",
  schema: z.object({
    orderNumber: z.string().min(1).max(200),
    forWhat: z.string().min(1).max(200),
    amount: z.string().min(1).max(40).meta(formatted("money")),
    whenLine: z.string().min(1).max(240),
    orderUrl: z.string().meta(url),
  }),
  subject: (d, t, s) => t("subject", { order: d.orderNumber, amount: d.amount, product: s.productName }),
  preheader: (d, t) => t("preheader", { amount: d.amount, what: d.forWhat }),
  fixtures: {
    "default": {
      "orderNumber": "EFY-HVX2AE",
      "amount": "$22.08",
      "forWhat": "items we couldn't supply",
      "whenLine": "It usually reaches your card in 5 to 10 business days.",
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="success" right={t("order", { order: data.orderNumber })} eyebrow={t("eyebrow")} fact={data.amount} line={data.whenLine} href={data.orderUrl} cta={t("view")} />
      <Gap h={28} />
      <Detail label={t("for")}>{t("forWhat", { what: data.forWhat })}</Detail>
      <Gap h={20} />
      <P tone="mutedInk">{t("sortIt", { email: sender.supportEmail })}</P>
      <Foot
        help={t("help", { email: sender.supportEmail })}
        why={t("why", { product: sender.productName })}
        sender={sender.productName}
        address={sender.postalAddress}
      />
    </>
  ),
})
