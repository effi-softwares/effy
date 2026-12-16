/** @jsxImportSource @email-kit/core */
import { defineEmail, url } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel } from "../_shared/kit"

/** 131: once a year, to the operational mailbox, for a departed driver whose data an administrator is keeping. */
export default defineEmail({
  id: "staff-driver-data-hold",
  purpose: "transactional",
  schema: z.object({
    name: z.string().min(1).max(200),
    reason: z.string().min(1).max(500),
    placedOn: z.string().min(1).max(60),
    driverUrl: z.string().meta(url),
  }),
  subject: (d, t) => t("subject", { name: d.name }),
  preheader: (_d, t) => t("preheader"),
  fixtures: {
    "default": {
      "name": "Sam Rivera",
      "reason": "Accident claim open with the insurer",
      "placedOn": "5 January 2027",
      "driverUrl": "https://back-office.dev.effyshopping.com/drivers/7d1f2c9a-0000-4000-8000-000000000000"
    }
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="ink" right={t("right")} eyebrow={t("eyebrow")} fact={data.name} line={t("line", { name: data.name, placedOn: data.placedOn, reason: data.reason })} href={data.driverUrl} cta={t("cta")} />
      <Gap h={28} />
      <P tone="mutedInk">{t("how")}</P>
      <Foot
        help={t("help", { email: sender.supportEmail })}
        why={t("why", { product: sender.productName })}
        sender={sender.productName}
        address={sender.postalAddress}
      />
    </>
  ),
})
