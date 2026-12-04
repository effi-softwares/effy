/** @jsxImportSource @email-kit/core */
import { defineEmail, Each, If, url } from "@email-kit/core"
import { z } from "zod"

import { Foot, Gap, P, Panel, T } from "../_shared/kit"

/**
 * 115: an important or direct back-office message by email (every customer; no marketing choice applies). The words are
 * the message's own. Offers and news go as `message-offer`.
 */
export default defineEmail({
  id: "message",
  purpose: "transactional",
  schema: z.object({
    title: z.string().min(1).max(120),
    preheader: z.string().min(1).max(160),
    paragraphs: z.array(z.object({ text: z.string().min(1).max(2000) })).min(1).max(80),
    /** The message's picture as its email JPEG (`emailPictureUrl(…, "wide")`); missing when it has none, or none yet. */
    imageUrl: z.string().regex(/\.(jpe?g|png|gif)$/).meta(url).optional(),
    buttonLabel: z.string().min(1).max(40),
    buttonUrl: z.string().meta(url),
  }),
  subject: (d) => d.title,
  preheader: (d) => d.preheader,
  fixtures: {
    default: {
      title: "Deliveries this Monday",
      preheader: "Monday is a public holiday: we're delivering as usual.",
      paragraphs: [{ text: "Monday is a public holiday. We're delivering as usual, from 8 am to 8 pm." }],
      buttonLabel: "Open in Effy",
      buttonUrl: "https://dev.effyshopping.com/",
    },
  },
  component: ({ data, t, sender }) => (
    <>
      <Panel tone="info" right={t("right")} eyebrow={t("eyebrow")} fact={data.title} href={data.buttonUrl} cta={data.buttonLabel} />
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
        why={t("why", { product: sender.productName })}
        sender={sender.productName}
        address={sender.postalAddress}
      />
    </>
  ),
})
