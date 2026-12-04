/** @jsxImportSource @email-kit/core */
import { defineEmail, Each, If, url } from "@email-kit/core"
import { z } from "zod"

import { A, Foot, Gap, P, Panel, T } from "../_shared/kit"

/**
 * 115: offers and news by email, only to customers who said yes in Effy's words. Carries the unsubscribe link here and
 * the RFC 8058 one-click headers (added by the sender). The words are the message's own.
 */
export default defineEmail({
  id: "message-offer",
  purpose: "marketing",
  schema: z.object({
    title: z.string().min(1).max(120),
    preheader: z.string().min(1).max(160),
    paragraphs: z.array(z.object({ text: z.string().min(1).max(2000) })).min(1).max(80),
    /** The message's picture as its email JPEG (`emailPictureUrl(…, "wide")`); missing when it has none, or none yet. */
    imageUrl: z.string().regex(/\.(jpe?g|png|gif)$/).meta(url).optional(),
    buttonLabel: z.string().min(1).max(40),
    buttonUrl: z.string().meta(url),
    /** What they said yes to ("offers", "news"). */
    reason: z.string().min(1).max(40),
    /** The one-tap way out (the website's unsubscribe page). */
    unsubscribeUrl: z.string().meta(url),
  }),
  subject: (d) => d.title,
  preheader: (d) => d.preheader,
  fixtures: {
    default: {
      title: "Summer fruit is in",
      preheader: "Mangoes, cherries and stone fruit, 10% off this week.",
      paragraphs: [
        { text: "Hi Sam, mangoes, cherries and stone fruit have just arrived from the growers." },
        { text: "This week they're 10% off, delivered today if you order by 2 pm." },
      ],
      imageUrl: "https://media.dev.effyshopping.com/renditions/promotions/messages-1/p/email-wide.jpg",
      buttonLabel: "Open in Effy",
      buttonUrl: "https://dev.effyshopping.com/aisles/fruit",
      reason: "offers",
      unsubscribeUrl: "https://dev.effyshopping.com/email/unsubscribe?t=abc",
    },
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="success" right={t("right")} eyebrow={t("eyebrow")} fact={data.title} href={data.buttonUrl} cta={data.buttonLabel} />
      <If when={data.imageUrl}>
        {(src) => (
          <table {...T}>
            <tbody>
              <tr>
                <td style={{ padding: "24px 0 0" }}>
                  <img src={src} alt="" width="536" height="268" style={{ display: "block", width: "100%", maxWidth: "536px", height: "auto", border: "0", borderRadius: "12px" }} />
                </td>
              </tr>
            </tbody>
          </table>
        )}
      </If>
      <Gap h={12} />
      <Each of={data.paragraphs}>
        {(p) => (
          <P top={16} pre>
            {p.text}
          </P>
        )}
      </Each>
      <Foot
        help={t("help", { email: sender.supportEmail })}
        why={
          <>
            {t("why", { reason: data.reason, product: sender.productName })}{" "}
            <A href={data.unsubscribeUrl}>
              {t("unsubscribe")}
            </A>
          </>
        }
        sender={sender.productName}
        address={sender.postalAddress}
      />
    </>
  ),
})
