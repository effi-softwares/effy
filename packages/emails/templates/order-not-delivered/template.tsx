/** @jsxImportSource @email-kit/core */
import { If, defineEmail, formatted, url } from "@email-kit/core"
import { z } from "zod"

import { Detail, Foot, Gap, P, Panel } from "../_shared/kit"

/** 135: the attempts limit was reached - the items are refunded, the delivery fee is kept. Never a warehouse's name. */
export default defineEmail({
  id: "order-not-delivered",
  purpose: "transactional",
  schema: z.object({
    orderNumber: z.string().min(1).max(200),
    attempts: z.string().min(1).max(4),
    items: z.string().min(1).max(600),
    refund: z.object({ amount: z.string().min(1).max(40).meta(formatted("money")), whenLine: z.string().min(1).max(240) }).optional(),
    orderUrl: z.string().meta(url),
  }),
  subject: (d, t, s) => t("subject", { order: d.orderNumber, product: s.productName }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "orderNumber": "EFY-HVX2AE",
      "attempts": "3",
      "items": "2 x Full cream milk 2 L, 1 x Sourdough loaf",
      "refund": {
        "amount": "$24.50",
        "whenLine": "It usually reaches your card in 5 to 10 business days."
      },
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    },
    "before-the-refund": {
      "orderNumber": "EFY-HVX2AE",
      "attempts": "3",
      "items": "1 x Sourdough loaf",
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="error" right={t("order", { order: data.orderNumber })} eyebrow={t("eyebrow")} fact={t("fact")} dot line={t("line", { attempts: data.attempts })} href={data.orderUrl} cta={t("view")} />
      <Gap h={28} />
      <Detail label={t("items")}>{data.items}</Detail>
      <If when={data.refund}>
        {(refund) => (
          <>
            <Gap h={12} />
            <Detail label={t("refunded")}>{refund.amount}</Detail>
            <P tone="mutedInk" top={4}>
              {refund.whenLine}
            </P>
          </>
        )}
      </If>
      <Gap h={12} />
      <P tone="mutedInk">{t("fee")}</P>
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
