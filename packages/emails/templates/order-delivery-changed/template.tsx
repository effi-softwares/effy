/** @jsxImportSource @email-kit/core */
import { If, defineEmail, url } from "@email-kit/core"
import { z } from "zod"

import { Detail, Foot, Gap, P, Panel } from "../_shared/kit"

/** 081: back-office moved a paid order between Effy and courier delivery. Never the staff reason or the fee. */
export default defineEmail({
  id: "order-delivery-changed",
  purpose: "transactional",
  schema: z.object({
    orderNumber: z.string().min(1).max(300),
    movedLine: z.string().min(1).max(300),
    arrivalLine: z.string().min(1).max(300),
    compensationLine: z.string().min(1).max(300).optional(),
    orderUrl: z.string().meta(url),
  }),
  subject: (d, t) => t("subject", { order: d.orderNumber }),
  preheader: (d) => d.movedLine,
  fixtures: {
    "default": {
      "orderNumber": "EFY-HVX2AE",
      "movedLine": "We moved your order to courier delivery.",
      "arrivalLine": "Usually arrives in 2–4 business days - an estimate, not a guaranteed date.",
      "compensationLine": "We've added 500 Effy points ($5.00) to your account for the change.",
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    },
    "toEffy": {
      "orderNumber": "EFY-HVX2AE",
      "movedLine": "We moved your order to delivery by Effy.",
      "arrivalLine": "Delivered by Effy · Tomorrow, 10 am – 12 pm",
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="info" right={t("order", { order: data.orderNumber })} eyebrow={t("eyebrow")} fact={t("fact")} dot line={data.movedLine} href={data.orderUrl} cta={t("view")} />
      <Gap h={28} />
      <Detail label={t("arriving")}>{data.arrivalLine}</Detail>
      <If when={data.compensationLine}>
        {(line) => (
          <P top={20} bold>
            {line}
          </P>
        )}
      </If>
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
