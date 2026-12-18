/** @jsxImportSource @email-kit/core */
import { If, defineEmail, formatted, url } from "@email-kit/core"
import { z } from "zod"

import { Detail, Foot, Gap, P, Panel } from "../_shared/kit"

/** 134: a warehouse could not supply the order, so the whole order was cancelled and is being refunded in full. */
export default defineEmail({
  id: "order-not-supplied",
  purpose: "transactional",
  schema: z.object({
    orderNumber: z.string().min(1).max(200),
    refund: z.object({ amount: z.string().min(1).max(40).meta(formatted("money")), whenLine: z.string().min(1).max(240) }).optional(),
    orderUrl: z.string().meta(url),
  }),
  subject: (d, t, s) => t("subject", { order: d.orderNumber, product: s.productName }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "orderNumber": "EFY-HVX2AE",
      "refund": {
        "amount": "$84.37",
        "whenLine": "It usually reaches your card in 5 to 10 business days."
      },
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    },
    "unpaid": {
      "orderNumber": "EFY-HVX2AE",
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="error" right={t("order", { order: data.orderNumber })} eyebrow={t("eyebrow")} fact={t("fact")} dot line={t("line")} href={data.orderUrl} cta={t("view")} />
      <If when={data.refund}>
        {(refund) => (
          <>
            <Gap h={28} />
            <Detail label={t("refunded")}>{refund.amount}</Detail>
            <P tone="mutedInk" top={4}>
              {refund.whenLine}
            </P>
          </>
        )}
      </If>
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
