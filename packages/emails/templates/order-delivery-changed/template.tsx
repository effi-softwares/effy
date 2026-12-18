/** @jsxImportSource @email-kit/core */
import { defineEmail, url } from "@email-kit/core"
import { z } from "zod"

import { Detail, Foot, Gap, P, Panel } from "../_shared/kit"

/** 133: staff changed an Effy order's delivery day. Never the staff reason or who changed it. */
export default defineEmail({
  id: "order-delivery-changed",
  purpose: "transactional",
  schema: z.object({
    orderNumber: z.string().min(1).max(300),
    /** `arrivesLine` of the new day: "Arrives Mon 22 Dec". */
    dayLine: z.string().min(1).max(120),
    orderUrl: z.string().meta(url),
  }),
  subject: (d, t) => t("subject", { order: d.orderNumber }),
  preheader: (d) => d.dayLine,
  fixtures: {
    "default": {
      "orderNumber": "EFY-HVX2AE",
      "dayLine": "Arrives Mon 22 Dec",
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="info" right={t("order", { order: data.orderNumber })} eyebrow={t("eyebrow")} fact={t("fact")} dot line={t("line")} href={data.orderUrl} cta={t("view")} />
      <Gap h={28} />
      <Detail label={t("arriving")}>{data.dayLine}</Detail>
      <Gap h={20} />
      <P tone="mutedInk">{t("sorry", { email: sender.supportEmail })}</P>
      <Foot
        help={t("help", { email: sender.supportEmail })}
        why={t("why", { product: sender.productName })}
        sender={sender.productName}
        address={sender.postalAddress}
      />
    </>
  ),
})
