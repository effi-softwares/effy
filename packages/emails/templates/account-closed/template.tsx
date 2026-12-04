/** @jsxImportSource @email-kit/core */
import { defineEmail, url } from "@email-kit/core"
import { z } from "zod"

import { Detail, Foot, Gap, P, Panel } from "../_shared/kit"

/** 122: the account is closed and will be erased on a date. Service message. */
export default defineEmail({
  id: "account-closed",
  purpose: "transactional",
  schema: z.object({
    closedOn: z.string().min(1).max(200),
    eraseOn: z.string().min(1).max(200),
    restoreUrl: z.string().meta(url),
  }),
  subject: (_d, t, s) => t("subject", { product: s.productName }),
  preheader: (d, t) => t("preheader", { date: d.eraseOn }),
  fixtures: {
    "default": {
      "closedOn": "4 December 2026",
      "eraseOn": "3 January 2027",
      "restoreUrl": "https://dev.effyshopping.com/account/restore"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="ink" right={t("right")} eyebrow={t("eyebrow")} fact={data.eraseOn} line={t("line")} href={data.restoreUrl} cta={t("cta")} />
      <Gap h={32} />
      <Detail label={data.closedOn}>{t("step1")}</Detail>
      <Detail label={t("until", { date: data.eraseOn })} top={16}>
        {t("step2")}
      </Detail>
      <Detail label={data.eraseOn} top={16}>
        {t("step3")}
      </Detail>
      <Gap h={24} />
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
