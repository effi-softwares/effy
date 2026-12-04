/** @jsxImportSource @email-kit/core */
import { defineEmail } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel } from "../_shared/kit"

/** A password was set or changed on a customer account (signs out every device). */
export default defineEmail({
  id: "account-password-changed",
  purpose: "transactional",
  schema: z.object({
    /** "added": the account had no password (it signed in by code or Google); "changed": it had one. */
    change: z.enum(["added", "changed"]),
  }),
  subject: (d, t, s) => t("subject", { change: d.change, product: s.productName }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "change": "changed"
    },
    "added": {
      "change": "added"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel
        tone="ink"
        right={t("right")}
        eyebrow={t("eyebrow")}
        fact={t("fact", { change: data.change })}
        dot
        line={t("line", { change: data.change })}
      />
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
