/** @jsxImportSource @email-kit/core */
import { defineEmail, url } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel } from "../_shared/kit"

/** 119: a person added to the back-office team. No code, no password, no link that signs in. */
export default defineEmail({
  id: "staff-invitation",
  purpose: "transactional",
  schema: z.object({
    role: z.string().min(1).max(80),
    backOfficeUrl: z.string().meta(url),
  }),
  subject: (_d, t, s) => t("subject", { product: s.productName }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "role": "Customer support",
      "backOfficeUrl": "https://back-office.dev.effyshopping.com"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="ink" right={t("right")} eyebrow={t("eyebrow")} fact={t("fact")} dot line={t("line", { product: sender.productName, role: data.role })} href={data.backOfficeUrl} cta={t("cta")} />
      <Gap h={28} />
      <P>{t("how")}</P>
      <P tone="mutedInk" top={12}>
        {t("safe")}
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
