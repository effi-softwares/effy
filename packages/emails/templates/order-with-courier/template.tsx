/** @jsxImportSource @email-kit/core */
import { If, defineEmail, url } from "@email-kit/core"
import { z } from "zod"

import { A, Detail, Foot, Gap, P, Panel } from "../_shared/kit"

/** A parcel from a courier order was handed to the courier (080). One link or none, never a count. */
export default defineEmail({
  id: "order-with-courier",
  purpose: "transactional",
  schema: z.object({
    orderNumber: z.string().min(1).max(200),
    courierName: z.string().min(1).max(200),
    reference: z.string().min(1).max(80).optional(),
    trackingUrl: z.string().meta(url).optional(),
    orderUrl: z.string().meta(url),
  }),
  subject: (d, t) => t("subject", { order: d.orderNumber }),
  preheader: (d, t) => t("preheader", { courier: d.courierName }),
  fixtures: {
    "default": {
      "orderNumber": "EFY-Q7TN4B",
      "courierName": "Australia Post",
      "reference": "AP1234567890",
      "trackingUrl": "https://auspost.com.au/mypost/track/details/AP1234567890",
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    },
    "noTracking": {
      "orderNumber": "EFY-Q7TN4B",
      "courierName": "Australia Post",
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="info" right={t("order", { order: data.orderNumber })} eyebrow={t("eyebrow")} fact={t("fact")} dot more={<>{data.courierName}.</>} line={t("line", { courier: data.courierName })} steps={[t("s1"), t("s2"), t("s3"), t("s4")]} at={2} href={data.orderUrl} cta={t("view")} />
      <If when={data.trackingUrl}>
        {(tracking) => (
          <P top={28}>
            <A href={tracking}>
              {t("track")}
            </A>
          </P>
        )}
      </If>
      <If when={data.reference}>
        {(ref) => (
          <Detail label={t("reference")} top={20}>
            {ref}
          </Detail>
        )}
      </If>
      <Gap h={20} />
      <P tone="mutedInk">{t("sortIt", { email: sender.supportEmail })}</P>
      <Foot
        help={t("help", { email: sender.supportEmail })}
        why={t("why", { product: sender.productName })}
        sender={sender.productName}
        address={sender.postalAddress}
      />
    </>
  ),
})
