/** @jsxImportSource @email-kit/core */
import { defineEmail, url } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel } from "../_shared/kit"

/** 119: told to every OTHER active administrator when someone is made one. */
export default defineEmail({
  id: "staff-admin-granted",
  purpose: "transactional",
  schema: z.object({
    name: z.string().min(1).max(200),
    email: z.string().min(1).max(200),
    actorName: z.string().min(1).max(200),
    when: z.string().min(1).max(200),
    backOfficeUrl: z.string().meta(url),
  }),
  subject: (d, t) => t("subject", { name: d.name }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "name": "Alex Chen",
      "email": "alex@effyshopping.com",
      "actorName": "Sam Rivers",
      "when": "4 Dec 2026, 10:14 am",
      "backOfficeUrl": "https://back-office.dev.effyshopping.com"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="ink" right={t("right")} eyebrow={t("eyebrow")} fact={data.name} line={t("line", { email: data.email, actor: data.actorName, when: data.when })} href={data.backOfficeUrl} cta={t("cta")} />
      <Gap h={28} />
      <P tone="mutedInk">{t("notYou")}</P>
      <Foot
        help={t("help", { email: sender.supportEmail })}
        why={t("why", { product: sender.productName })}
        sender={sender.productName}
        address={sender.postalAddress}
      />
    </>
  ),
})
