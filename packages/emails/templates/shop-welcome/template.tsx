/** @jsxImportSource @email-kit/core */
import { defineEmail, url } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel } from "../_shared/kit"

/** A shop sign-in account was made in back-office: the shop's manager, or a person added to its team. */
export default defineEmail({
  id: "shop-welcome",
  purpose: "transactional",
  schema: z.object({
    firstName: z.string().min(1).max(120),
    shopName: z.string().min(1).max(120),
    role: z.string().min(1).max(120),
    shopUrl: z.string().meta(url),
  }),
  subject: (d, t, s) => t("subject", { shop: d.shopName, product: s.productName }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "firstName": "Priya",
      "shopName": "Fitzroy Fresh",
      "role": "Warehouse manager",
      "shopUrl": "https://shop.dev.effyshopping.com"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="ink" right={t("right")} eyebrow={t("eyebrow", { name: data.firstName })} fact={t("fact")} dot line={t("line", { shop: data.shopName, product: sender.productName, role: data.role })} href={data.shopUrl} cta={t("cta")} />
      <Gap h={28} />
      <P>{t("how")}</P>
      <P tone="mutedInk" top={12}>
        {t("safe")}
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
