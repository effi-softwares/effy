/** @jsxImportSource @email-kit/core */
import { defineEmail, secretUrl } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel } from "../_shared/kit"

/** Double opt-in for offers and news: nothing is sent until this link is used. */
export default defineEmail({
  id: "newsletter-confirmation",
  purpose: "consent-request",
  schema: z.object({
    confirmUrl: z.string().meta(secretUrl),
    expiresIn: z.string().min(1).max(60),
  }),
  subject: (_d, t, s) => t("subject", { product: s.productName }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "confirmUrl": "https://dev.effyshopping.com/newsletter/confirm?t=abc123",
      "expiresIn": "48 hours"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="info" right={t("right")} eyebrow={t("eyebrow")} fact={t("fact")} dot line={t("line", { product: sender.productName })} href={data.confirmUrl} cta={t("cta")} />
      <Gap h={28} />
      <P tone="mutedInk">{t("expires", { expires: data.expiresIn })}</P>
      <P tone="mutedInk" top={12}>
        {t("notYou")}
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
