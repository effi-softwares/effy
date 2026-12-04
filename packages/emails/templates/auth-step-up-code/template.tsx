/** @jsxImportSource @email-kit/core */
import { defineEmail } from "@email-kit/core"
import { z } from "zod"

import { CodeEmail } from "../_shared/code"

/** The code that finishes a sign-in Cognito asked to confirm. Sent by Cognito: its CustomMessage trigger renders this with `code: "{####}"`, which Cognito fills. */
export default defineEmail({
  id: "auth-step-up-code",
  purpose: "transactional",
  // Not `secret`: the code starts the subject, so phones can autofill it (README). "{####}" is Cognito's placeholder.
  schema: z.object({ code: z.string().regex(/^(\{####\}|[0-9]{6})$/) }),
  subject: (d, t, s) => t("subject", { code: d.code, product: s.productName }),
  preheader: (_d, t) => t("preheader"),
  fixtures: { default: { code: "{####}" }, digits: { code: "482917" } },
  component: ({ data, t, sender }) => (
    <CodeEmail
      right={t("right")}
      eyebrow={t("eyebrow")}
      code={data.code}
      line={t("line", { product: sender.productName })}
      safe={t("safe")}
      help={t("help", { email: sender.supportEmail })}
      why={t("why", { product: sender.productName })}
      sender={sender.productName}
      address={sender.postalAddress}
    />
  ),
})
