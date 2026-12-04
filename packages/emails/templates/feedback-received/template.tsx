/** @jsxImportSource @email-kit/core */
import { defineEmail } from "@email-kit/core"
import { z } from "zod"

import { Detail, Foot, Gap, P, Panel } from "../_shared/kit"

/** 046: a customer's feedback arrived; a person will read it. */
export default defineEmail({
  id: "feedback-received",
  purpose: "transactional",
  schema: z.object({
    referenceCode: z.string().min(1).max(80),
    category: z.string().min(1).max(80),
  }),
  subject: (_d, t, s) => t("subject", { product: s.productName }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "referenceCode": "FB-7K2M9Q",
      "category": "Delivery"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="info" right={t("right")} eyebrow={t("eyebrow")} fact={t("fact")} dot line={t("line", { category: data.category })} />
      <Gap h={28} />
      <Detail label={t("reference")}>{data.referenceCode}</Detail>
      <P tone="mutedInk" top={20}>
        {t("reply")}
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
