/** @jsxImportSource @email-kit/core */
import { defineEmail, Each, If, url } from "@email-kit/core"
import { z } from "zod"

import { A, Foot, Gap, P, Panel } from "../_shared/kit"

/**
 * 134: every part of a courier order has been sent. Each tracking link the warehouses gave, as "Track parcel" (never a
 * warehouse or a count of parcels in words); none given → tracking follows by email. Always said as an estimate.
 */
export default defineEmail({
  id: "order-sent-by-courier",
  purpose: "transactional",
  schema: z.object({
    orderNumber: z.string().min(1).max(200),
    estimate: z.string().min(1).max(200),
    tracking: z.array(z.object({ url: z.string().meta(url) })).max(10),
    /** No link was given: tracking follows by email. */
    trackingLater: z.boolean().optional(),
    orderUrl: z.string().meta(url),
  }),
  subject: (d, t, s) => t("subject", { order: d.orderNumber, product: s.productName }),
  preheader: (d, t) => t("preheader", { estimate: d.estimate }),
  fixtures: {
    "default": {
      "orderNumber": "EFY-HVX2AE",
      "estimate": "Courier delivery - usually 3-5 business days",
      "tracking": [{ "url": "https://auspost.com.au/mypost/track/details/ABC123" }],
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    },
    "no-tracking": {
      "orderNumber": "EFY-HVX2AE",
      "estimate": "Courier delivery - usually 3-5 business days",
      "tracking": [],
      "trackingLater": true,
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="brand" right={t("order", { order: data.orderNumber })} eyebrow={t("eyebrow")} fact={t("fact")} dot line={data.estimate} href={data.orderUrl} cta={t("view")} />
      <Gap h={20} />
      <Each of={data.tracking}>
        {(x) => (
          <P top={4}>
            <A href={x.url}>{t("track")}</A>
          </P>
        )}
      </Each>
      <If when={data.trackingLater}>{() => <P tone="mutedInk">{t("trackingLater")}</P>}</If>
      <Gap h={20} />
      <Foot
        help={t("help", { email: sender.supportEmail })}
        why={t("why", { product: sender.productName })}
        sender={sender.productName}
        address={sender.postalAddress}
      />
    </>
  ),
})
