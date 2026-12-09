/** @jsxImportSource @email-kit/core */
import { defineEmail, formatted, url } from "@email-kit/core"
import { z } from "zod"

import { Detail, Foot, Gap, P, Panel } from "../_shared/kit"

/** 074: points were added (store credit). Reason words from the account page's vocabulary; never the staff note. */
export default defineEmail({
  id: "points-credited",
  purpose: "transactional",
  schema: z.object({
    points: z.string().min(1).max(200),
    reasonWords: z.string().min(1).max(200),
    expiresOn: z.string().min(1).max(200),
    value: z.string().min(1).max(40).meta(formatted("money")),
    pointsUrl: z.string().meta(url),
  }),
  subject: (d, t, s) => t("subject", { points: d.points, product: s.productName }),
  preheader: (d, t) => t("preheader", { value: d.value }),
  fixtures: {
    "default": {
      "points": "500",
      "value": "$5.00",
      "reasonWords": "A thank-you for your order EFY-HVX2AE",
      "expiresOn": "Friday 4 June 2027",
      "pointsUrl": "https://dev.effyshopping.com/account/points"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="success" right={t("right")} eyebrow={t("eyebrow")} fact={t("fact", { points: data.points })} dot more={t("more", { value: data.value })} line={t("line", { reason: data.reasonWords })} href={data.pointsUrl} cta={t("cta")} />
      <Gap h={28} />
      <Detail label={t("useBy")}>{data.expiresOn}</Detail>
      <P step="bodySm" tone="mutedInk" top={20}>
        {t("fine")}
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
