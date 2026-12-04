/** @jsxImportSource @email-kit/core */
import { defineEmail } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel } from "../_shared/kit"

/** A new driver's sign-in account was made in back-office (fleet). No code, no password, no link that signs in. */
export default defineEmail({
  id: "driver-welcome",
  purpose: "transactional",
  schema: z.object({
    firstName: z.string().min(1).max(80),
  }),
  subject: (_d, t, s) => t("subject", { product: s.productName }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "firstName": "Sam"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="ink" right={t("right")} eyebrow={t("eyebrow", { name: data.firstName })} fact={t("fact")} dot line={t("line", { product: sender.productName })} />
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
