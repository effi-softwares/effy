/** @jsxImportSource @email-kit/core */
import { defineEmail, secret } from "@email-kit/core"
import { z } from "zod"

import { CodeEmail } from "../_shared/code"

/** The code that confirms a changed email address. Sent by Cognito: its CustomMessage trigger renders this with `code: "{####}"`, which Cognito fills. */
export default defineEmail({
  id: "auth-email-verification-code",
  purpose: "transactional",
  schema: z.object({ code: z.string().min(1).max(8).meta(secret) }),
  subject: (_d, t, s) => t("subject", { product: s.productName }),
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
