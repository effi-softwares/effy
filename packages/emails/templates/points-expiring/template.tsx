/** @jsxImportSource @email-kit/core */
import { defineEmail, formatted, url } from "@email-kit/core"
import { z } from "zod"

import { A, Foot, P, Panel } from "../_shared/kit"

/** 074: some points expire soon. */
export default defineEmail({
  id: "points-expiring",
  purpose: "transactional",
  schema: z.object({
    points: z.string().min(1).max(200),
    expiresOn: z.string().min(1).max(200),
    value: z.string().min(1).max(40).meta(formatted("money")),
    pointsUrl: z.string().meta(url),
    shopUrl: z.string().meta(url),
  }),
  subject: (d, t, s) => t("subject", { points: d.points, date: d.expiresOn, product: s.productName }),
  preheader: (d, t) => t("preheader", { value: d.value }),
  fixtures: {
    "default": {
      "points": "500",
      "value": "$5.00",
      "expiresOn": "Friday 11 December 2026",
      "pointsUrl": "https://dev.effyshopping.com/account/points",
      "shopUrl": "https://dev.effyshopping.com/"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="info" right={t("right")} eyebrow={t("eyebrow", { date: data.expiresOn })} fact={t("fact", { points: data.points })} dot more={t("more", { value: data.value })} line={t("line")} href={data.shopUrl} cta={t("cta")} />
      <P top={28}>
        <A href={data.pointsUrl}>
          {t("balance")}
        </A>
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
