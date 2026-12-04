/** @jsxImportSource @email-kit/core */
import { defineEmail } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel } from "../_shared/kit"

/** 122: sent once, after erasure, to an address Effy no longer holds. admin's deliverability ignores its events (ACCOUNT_ERASED_TEMPLATE). */
export default defineEmail({
  id: "account-erased",
  purpose: "transactional",
  schema: z.object({
    erasedOn: z.string().min(1).max(200),
  }),
  subject: (_d, t, s) => t("subject", { product: s.productName }),
  preheader: (d, t) => t("preheader", { date: d.erasedOn }),
  fixtures: {
    "default": {
      "erasedOn": "3 January 2027"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="ink" right={t("right")} eyebrow={t("eyebrow")} fact={data.erasedOn} line={t("line")} />
      <Gap h={28} />
      <P>{t("kept")}</P>
      <P tone="mutedInk" top={16}>
        {t("last")}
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
