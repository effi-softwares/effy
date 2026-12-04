/** @jsxImportSource @email-kit/core */
import { If, defineEmail, url } from "@email-kit/core"
import { z } from "zod"

import { A, Foot, Gap, P, Panel } from "../_shared/kit"
import { Photos } from "../_shared/photos"

/** Every package of the order has arrived. Pilot fix 24: a link to the door photo when there is one. */
export default defineEmail({
  id: "order-delivered",
  purpose: "transactional",
  schema: z.object({
    orderNumber: z.string().min(1).max(200),
    deliveredOn: z.string().min(1).max(200),
    orderUrl: z.string().meta(url),
    photoUrl: z.string().meta(url).optional(),
    photos: z.array(z.object({ name: z.string().min(1).max(200), imageUrl: z.string().regex(/\.(jpe?g|png|gif)$/).meta(url) })).max(4).optional(),
  }),
  subject: (d, t, s) => t("subject", { order: d.orderNumber, product: s.productName }),
  preheader: (d, t) => t("preheader", { date: d.deliveredOn }),
  fixtures: {
    "default": {
      "orderNumber": "EFY-HVX2AE",
      "deliveredOn": "Thursday 4 December 2026",
      "orderUrl": "https://dev.effyshopping.com/orders/1",
      "photoUrl": "https://dev.effyshopping.com/orders/1#delivery-photo",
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
    "plain": {
      "orderNumber": "EFY-HVX2AE",
      "deliveredOn": "Thursday 4 December 2026",
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="success" right={t("order", { order: data.orderNumber })} eyebrow={t("eyebrow")} fact={t("fact")} dot line={t("line", { date: data.deliveredOn, product: sender.productName })} steps={[t("s1"), t("s2"), t("s3"), t("s4")]} at={3} href={data.orderUrl} cta={t("view")} />
      <Gap h={28} />
      <Photos of={data.photos} />
      <If when={data.photoUrl}>
        {(photo) => (
          <P top={20}>
            {t("photo")}{" "}
            <A href={photo}>
              {t("seePhoto")}
            </A>
          </P>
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
