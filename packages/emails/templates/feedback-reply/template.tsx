/** @jsxImportSource @email-kit/core */
import { defineEmail } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel, Quote } from "../_shared/kit"

/** 046: staff replied to a customer's feedback. The reply is staff's own words. */
export default defineEmail({
  id: "feedback-reply",
  purpose: "transactional",
  schema: z.object({
    replyBody: z.string().min(1).max(5000),
    originalMessage: z.string().min(1).max(5000),
    category: z.string().min(1).max(80),
    referenceCode: z.string().min(1).max(80),
  }),
  subject: (d, t, s) => t("subject", { ref: d.referenceCode, product: s.productName }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "replyBody": "Thanks for letting us know. We've spoken with the team, and your next order will be packed with the cold items together.\n\nWe're sorry it happened.",
      "originalMessage": "My frozen peas arrived soft.",
      "category": "Delivery",
      "referenceCode": "FB-7K2M9Q"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="info" right={t("right")} eyebrow={t("eyebrow")} fact={t("fact")} dot line={t("line", { category: data.category, ref: data.referenceCode })} />
      <Gap h={28} />
      <P pre>{data.replyBody}</P>
      <Gap h={28} />
      <P step="bodySm" tone="mutedInk">
        {t("youWrote")}
      </P>
      <Gap h={8} />
      <Quote>
        <P tone="mutedInk" pre>
          {data.originalMessage}
        </P>
      </Quote>
      <P tone="mutedInk" top={20}>
        {t("more")}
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
