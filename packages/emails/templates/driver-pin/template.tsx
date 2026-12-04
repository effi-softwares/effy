/** @jsxImportSource @email-kit/core */
import { defineEmail } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel } from "../_shared/kit"

/** 124: a driver's PIN for Effy phones was set, changed or cleared. Never the PIN, and no link that signs in. */
export default defineEmail({
  id: "driver-pin",
  purpose: "transactional",
  schema: z.object({
    heading: z.string().min(1).max(200),
    line: z.string().min(1).max(200),
  }),
  subject: (d) => d.heading,
  preheader: (d) => d.line,
  fixtures: {
    "default": {
      "heading": "Your Effy PIN was changed",
      "line": "Your PIN for signing in on Effy phones was changed. If this wasn't you, call dispatch."
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="ink" right={t("right")} eyebrow={t("eyebrow")} fact={data.heading} dot line={data.line} />
      <Gap h={28} />
      <P tone="mutedInk">{t("never")}</P>
      <Foot
        help={t("help", { email: sender.supportEmail })}
        why={t("why", { product: sender.productName })}
        sender={sender.productName}
        address={sender.postalAddress}
      />
    </>
  ),
})
