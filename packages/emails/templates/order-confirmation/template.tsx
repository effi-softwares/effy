/** @jsxImportSource @email-kit/core */
import { defineEmail, Each, formatted, If, Unless, url } from "@email-kit/core"
import { z } from "zod"

import { Detail, Foot, Gap, ItemRow, MoneyRow, P, Panel, Photos, Section } from "../_shared/kit"

const text = () => z.string().min(1).max(200)
const money = () => z.string().min(1).max(40).meta(formatted("money"))

/** The receipt: what was paid for and when it arrives. Sent once per order, from `receipt_dispatch`. */
export default defineEmail({
  id: "order-confirmation",
  purpose: "transactional",
  schema: z.object({
    orderNumber: text(),
    placedAt: text().meta(formatted("date-time")),
    /** The headline's second half: "Today, 4 pm – 6 pm", "Fri 5 Dec", "As soon as possible", "2–4 business days". */
    arrival: text(),
    /** Said under it when the fact needs it: courier's "an estimate" sentence, "Any time during the day". */
    arrivalNote: z.string().max(240).optional(),
    preheader: z.string().min(1).max(160),
    items: z
      .array(z.object({ name: text(), quantity: z.string().min(1).max(10), unitPrice: money(), lineTotal: money() }))
      .min(1)
      .max(60),
    /** Up to four of the items' pictures, on the panel. */
    photos: z.array(z.object({ name: text(), imageUrl: z.string().regex(/\.(jpe?g|png|gif)$/).meta(url) })).min(1).max(4).optional(),
    /** "And 12 more items": past 60 lines the receipt lists the rest on the order page. */
    moreItems: z.string().max(80).optional(),
    subtotal: money(),
    discount: z.object({ label: text(), amount: money() }).optional(),
    deliveryLines: z.array(z.object({ label: text(), amount: money() })).max(8),
    total: money(),
    pointsPaid: z.string().max(120).optional(),
    paymentMethod: z.string().max(120).optional(),
    deliveryAddress: z.string().min(1).max(400),
    /** Missing: the same as the delivery address. */
    billingAddress: z.string().max(400).optional(),
    orderUrl: z.string().meta(url),
  }),
  subject: (d, t, s) => t("subject", { order: d.orderNumber, product: s.productName }),
  preheader: (d) => d.preheader,
  fixtures: {
    default: {
      orderNumber: "EFY-HVX2AE",
      placedAt: "4 December 2026 at 10:14 am",
      arrival: "Today, 4\u00a0pm ⁠–⁠ 6\u00a0pm",
      preheader: "Arriving today, 4 pm – 6 pm.",
      items: [
        { name: "Cavendish bananas 1 kg", quantity: "2", unitPrice: "$3.84", lineTotal: "$7.68" },
        { name: "White sourdough loaf 750 g", quantity: "1", unitPrice: "$6.24", lineTotal: "$6.24" },
        { name: "Barossa Valley shiraz 750 ml", quantity: "1", unitPrice: "$22.08", lineTotal: "$22.08" },
      ],
      photos: [
        { name: "Cavendish bananas 1 kg", imageUrl: "https://media.dev.effyshopping.com/renditions/products/example/1/email-thumb.jpg" },
        { name: "White sourdough loaf 750 g", imageUrl: "https://media.dev.effyshopping.com/renditions/products/example/2/email-thumb.jpg" },
      ],
      subtotal: "$36.00",
      discount: { label: "Discount · Summer fruit 10% off", amount: "$0.77" },
      deliveryLines: [
        { label: "Delivery", amount: "$6.90" },
        { label: "Delivery today", amount: "$2.00" },
      ],
      total: "$44.13",
      paymentMethod: "Visa ending 4242",
      deliveryAddress: "Sam Taylor\n12 Sample Street\nBrunswick VIC 3056\nAustralia",
      orderUrl: "https://dev.effyshopping.com/orders/1",
    },
    courierWithPoints: {
      orderNumber: "EFY-Q7TN4B",
      placedAt: "4 December 2026 at 10:14 am",
      arrival: "2–4 business days",
      arrivalNote: "Delivered by a courier partner. Usually arrives in 2–4 business days - an estimate, not a guaranteed date.",
      preheader: "Usually arrives in 2–4 business days - an estimate, not a guaranteed date.",
      items: [{ name: "Plush cotton bath towel", quantity: "2", unitPrice: "$21.12", lineTotal: "$42.24" }],
      subtotal: "$42.24",
      deliveryLines: [{ label: "Courier delivery", amount: "$9.00" }],
      total: "$51.24",
      pointsPaid: "1,000 Effy points ($10.00)",
      paymentMethod: "Mastercard ending 4444 ($41.24)",
      deliveryAddress: "Sam Taylor\n4 Long Road\nBallarat VIC 3350",
      billingAddress: "Sam Taylor\n12 Sample Street\nBrunswick VIC 3056",
      orderUrl: "https://dev.effyshopping.com/orders/2",
    },
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel
        tone="info"
        right={t("order", { order: data.orderNumber })}
        eyebrow={t("eyebrow")}
        fact={t("fact")}
        dot
        more={<>{data.arrival}.</>}
        line={t("line")}
        steps={[t("s1"), t("s2"), t("s3"), t("s4")]}
        at={0}
        href={data.orderUrl}
        cta={t("view")}
      >
        <If when={data.arrivalNote}>
          {(note) => (
            <>
              <P step="bodySm" tone="status.info.onFill">
                {note}
              </P>
              <Gap h={20} />
            </>
          )}
        </If>
        <Photos of={data.photos} />
      </Panel>
      <Gap h={40} />
      <Section>{t("items")}</Section>
      <Each of={data.items}>
        {(item) => (
          <ItemRow
            name={item.name}
            sub={t("each", { quantity: item.quantity, price: item.unitPrice })}
            amount={item.lineTotal}
          />
        )}
      </Each>
      <If when={data.moreItems}>
        {(more) => (
          <P step="bodySm" tone="mutedInk" top={8}>
            {more}
          </P>
        )}
      </If>
      <MoneyRow label={t("subtotal")} amount={data.subtotal} />
      <If when={data.discount}>{(d) => <MoneyRow label={d.label} amount={t("minus", { amount: d.amount })} />}</If>
      <Each of={data.deliveryLines}>{(l) => <MoneyRow label={l.label} amount={l.amount} />}</Each>
      <MoneyRow strong label={t("total")} amount={data.total} />
      <If when={data.pointsPaid}>
        {(p) => (
          <P step="bodySm" tone="mutedInk" align="end" top={6}>
            {t("paidWith", { method: p })}
          </P>
        )}
      </If>
      <If when={data.paymentMethod}>
        {(p) => (
          <P step="bodySm" tone="mutedInk" align="end" top={2}>
            {t("paidWith", { method: p })}
          </P>
        )}
      </If>
      <Gap h={28} />
      <Detail label={t("to")}>
        <span style={{ whiteSpace: "pre-line" }}>{data.deliveryAddress}</span>
      </Detail>
      <Detail label={t("billing")} top={16}>
        <If when={data.billingAddress}>{(b) => <span style={{ whiteSpace: "pre-line" }}>{b}</span>}</If>
        <Unless when={data.billingAddress}>{t("sameAsDelivery")}</Unless>
      </Detail>
      <Detail label={t("placed")} top={16}>
        {data.placedAt}
      </Detail>
      <Gap h={20} />
      <P step="bodySm" tone="mutedInk">
        {t("gst")}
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
