/** @jsxImportSource @email-kit/core */
import { defineEmail, url } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel } from "../_shared/kit"

/** A driver couldn't deliver. Why, in plain words; never the driver's own note. */
export default defineEmail({
  id: "order-delivery-failed",
  purpose: "transactional",
  schema: z.object({
    orderNumber: z.string().min(1).max(200),
    reasonLine: z.string().min(1).max(200),
    orderUrl: z.string().meta(url),
  }),
  subject: (d, t) => t("subject", { order: d.orderNumber }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "orderNumber": "EFY-HVX2AE",
      "reasonLine": "No one was home.",
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="error" right={t("order", { order: data.orderNumber })} eyebrow={t("eyebrow")} fact={t("fact")} dot line={data.reasonLine} href={data.orderUrl} cta={t("view")} />
      <Gap h={28} />
      <P>{t("next")}</P>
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
