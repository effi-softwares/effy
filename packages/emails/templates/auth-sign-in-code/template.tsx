/** @jsxImportSource @email-kit/core */
import { defineEmail, If, Unless } from "@email-kit/core"
import { z } from "zod"

import { CodeEmail } from "../_shared/code"

/** 035: the six-digit sign-in code the platform issues itself (every audience). Not `secret`: the code starts the subject, so phones can autofill it (README). */
export default defineEmail({
  id: "auth-sign-in-code",
  purpose: "transactional",
  schema: z.object({ code: z.string().regex(/^[0-9]{6}$/), expiryMinutes: z.number().int().min(1).max(60), isInternal: z.boolean() }),
  subject: (d, t, s) => t("subject", { code: d.code, product: s.productName }),
  preheader: (d, t) => t("preheader", { minutes: d.expiryMinutes }),
  fixtures: {
    default: { code: "482917", expiryMinutes: 5, isInternal: false },
    staff: { code: "093514", expiryMinutes: 10, isInternal: true },
  },
  component: ({ data, t, sender }) => (
    <CodeEmail
      right={t("right")}
      eyebrow={t("eyebrow")}
      code={data.code}
      line={
        <>
          <If when={data.isInternal}>{t("lineWork", { minutes: data.expiryMinutes })}</If>
          <Unless when={data.isInternal}>{t("line", { minutes: data.expiryMinutes })}</Unless>
        </>
      }
      safe={t("safe")}
      help={t("help", { email: sender.supportEmail })}
      why={t("why", { product: sender.productName })}
      sender={sender.productName}
      address={sender.postalAddress}
    />
  ),
})
