/** @jsxImportSource @email-kit/core */
import { defineEmail } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel } from "../_shared/kit"

/** 122: a closed account was restored before its erasure date. Service message. */
export default defineEmail({
  id: "account-restored",
  purpose: "transactional",
  schema: z.object({
    restoredOn: z.string().min(1).max(200),
  }),
  subject: (_d, t, s) => t("subject", { product: s.productName }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "restoredOn": "6 December 2026"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="success" right={t("right")} eyebrow={t("eyebrow")} fact={t("fact")} dot line={t("line", { date: data.restoredOn })} />
      <Gap h={28} />
      <P tone="mutedInk">{t("notYou", { email: sender.supportEmail })}</P>
      <Foot
        help={t("help", { email: sender.supportEmail })}
        why={t("why", { product: sender.productName })}
        sender={sender.productName}
        address={sender.postalAddress}
      />
    </>
  ),
})
