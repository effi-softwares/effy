/** @jsxImportSource @email-kit/core */
import { Each, If, defineEmail, url } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, ImageCell, ItemRow, P, Panel, Thumb } from "../_shared/kit"

/** Items the shops couldn't supply, in the order page's words (sold names, sizes included). */
export default defineEmail({
  id: "order-items-unavailable",
  purpose: "transactional",
  schema: z.object({
    orderNumber: z.string().min(1).max(200),
    count: z.number().int().min(1).max(200),
    items: z.array(z.object({ name: z.string().min(1).max(200), quantity: z.string().min(1).max(10), imageUrl: z.string().regex(/\.(jpe?g|png|gif)$/).meta(url).optional() })).min(1).max(60),
    orderUrl: z.string().meta(url),
  }),
  subject: (d, t) => t("subject", { order: d.orderNumber }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "orderNumber": "EFY-HVX2AE",
      "count": 2,
      "items": [
        {
          "name": "Barossa Valley shiraz 750 ml",
          "quantity": "1",
          "imageUrl": "https://media.dev.effyshopping.com/renditions/products/example/3/w160.jpg"
        },
        {
          "name": "Free-range eggs - 12 pack",
          "quantity": "2"
        }
      ],
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    },
    "one": {
      "orderNumber": "EFY-HVX2AE",
      "count": 1,
      "items": [
        {
          "name": "Free-range eggs - 12 pack",
          "quantity": "1"
        }
      ],
      "orderUrl": "https://dev.effyshopping.com/orders/1"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="error" right={t("order", { order: data.orderNumber })} eyebrow={t("eyebrow")} fact={t("fact", { count: data.count })} line={t("line")} href={data.orderUrl} cta={t("view")} />
      <Gap h={28} />
      <P as="h2" step="h3">
        {t("missing")}
      </P>
      <Gap h={4} />
      <Each of={data.items}>
        {(item) => (
          <ItemRow
            image={
              <If when={item.imageUrl}>
                {(src) => (
                  <ImageCell>
                    <Thumb src={src} alt="" />
                  </ImageCell>
                )}
              </If>
            }
            name={item.name}
            sub={t("qty", { quantity: item.quantity })}
          />
        )}
      </Each>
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
