/** @jsxImportSource @email-kit/core */
import { defineEmail, url } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel } from "../_shared/kit"
import { Photos } from "../_shared/photos"

/** Pilot fix 14: an Effy order has left the hub on a van. Never a parcel, shop or driver name. */
export default defineEmail({
  id: "order-out-for-delivery",
  purpose: "transactional",
  schema: z.object({
    orderNumber: z.string().min(1).max(200),
    arrival: z.string().min(1).max(200),
    orderUrl: z.string().meta(url),
    photos: z.array(z.object({ name: z.string().min(1).max(200), imageUrl: z.string().regex(/\.(jpe?g|png|gif)$/).meta(url) })).max(4).optional(),
  }),
  subject: (d, t) => t("subject", { order: d.orderNumber }),
  preheader: (d, t) => t("preheader", { arrival: d.arrival }),
  fixtures: {
    "default": {
      "orderNumber": "EFY-HVX2AE",
      "arrival": "Today, 4 pm ⁠–⁠ 6 pm",
      "orderUrl": "https://dev.effyshopping.com/orders/1",
      "photos": [
        {
          "name": "Cavendish bananas 1 kg",
          "imageUrl": "https://media.dev.effyshopping.com/renditions/products/example/1/w160.jpg"
        },
        {
          "name": "White sourdough loaf 750 g",
          "imageUrl": "https://media.dev.effyshopping.com/renditions/products/example/2/w160.jpg"
        },
        {
          "name": "Barossa Valley shiraz 750 ml",
          "imageUrl": "https://media.dev.effyshopping.com/renditions/products/example/3/w160.jpg"
        }
      ]
    },
    "untimed": {
      "orderNumber": "EFY-HVX2AE",
      "arrival": "Today",
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="info" right={t("order", { order: data.orderNumber })} eyebrow={t("eyebrow")} fact={data.arrival} dot line={t("line", { product: sender.productName })} steps={[t("s1"), t("s2"), t("s3"), t("s4")]} at={2} href={data.orderUrl} cta={t("view")} />
      <Gap h={28} />
      <Photos of={data.photos} />
      <Gap h={20} />
      <P tone="mutedInk">{t("phone")}</P>
      <Foot
        help={t("help", { email: sender.supportEmail })}
        why={t("why", { product: sender.productName })}
        sender={sender.productName}
        address={sender.postalAddress}
      />
    </>
  ),
})
