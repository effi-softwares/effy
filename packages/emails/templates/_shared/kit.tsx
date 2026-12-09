/** @jsxImportSource @email-kit/core */
// Every email opens on one coloured panel with an editorial headline: blue = in progress, green = done or good news,
// rose = a problem, black = security and the account. Below it the details sit on white, and the foot is a quiet band.
// Colours are theme roles (email-kit.config.ts); every text cell carries `dir`.
import { font } from "@email-kit/components"
import { type Child, Each, If, type ListPlaceholder, type MaybePlaceholder, type TextValue, type ThemeRole, type TypeStep, role, useDirection } from "@email-kit/core"

type Tone = "info" | "success" | "error" | "ink"

const fill = (t: Tone): ThemeRole => (t === "ink" ? "inverse" : `status.${t}.fill`)
const onFill = (t: Tone): ThemeRole => (t === "ink" ? "inverseInk" : `status.${t}.onFill`)
const track = (t: Tone): ThemeRole => (t === "ink" ? "strongBorder" : `status.${t}.border`)

/** A layout table: no borders, no spacing, announced as nothing. */
export const T = { role: "presentation", width: "100%", cellpadding: "0", cellspacing: "0", border: "0" } as const

type Align = "start" | "end" | "center"

function side(align: Align | undefined): "left" | "right" | "center" {
  const rtl = useDirection() === "rtl"
  if (align === "center") return "center"
  if (align === "end") return rtl ? "left" : "right"
  return rtl ? "right" : "left"
}

/** One block of text: a type step, a colour role, space above it. */
export function P(p: {
  readonly step?: TypeStep
  readonly tone?: ThemeRole
  readonly align?: Align
  readonly top?: number
  readonly bold?: boolean
  readonly as?: "p" | "h1" | "h2"
  readonly cls?: string
  /** Keep the text's own line breaks (a person's words, an address). */
  readonly pre?: boolean
  readonly children?: Child
}) {
  const Tag = p.as ?? "p"
  return (
    <Tag
      class={p.cls}
      dir={useDirection()}
      style={{
        margin: "0",
        padding: `${p.top ?? 0}px 0 0`,
        ...font(p.step ?? "body"),
        color: role(p.tone ?? "ink"),
        textAlign: side(p.align),
        ...(p.bold && { fontWeight: 700 }),
        ...(p.pre && { whiteSpace: "pre-line" }),
      }}
    >
      {p.children}
    </Tag>
  )
}

/** Vertical space. */
export function Gap(p: { readonly h: number }) {
  return (
    <table {...T}>
      <tbody>
        <tr>
          <td height={String(p.h)} style={{ height: `${p.h}px`, lineHeight: `${p.h}px`, fontSize: "1px" }}>
            &nbsp;
          </td>
        </tr>
      </tbody>
    </table>
  )
}

/** A hairline across the page; `strong` in the ink, under a section's label. */
export function Rule(p: { readonly strong?: boolean } = {}) {
  return (
    <table {...T}>
      <tbody>
        <tr>
          <td height="1" style={{ height: "1px", lineHeight: "1px", fontSize: "1px", backgroundColor: role(p.strong ? "ink" : "hairline") }}>
            &nbsp;
          </td>
        </tr>
      </tbody>
    </table>
  )
}

/** The order's four steps as bars; the steps up to `at` are filled. */
function Steps(p: { readonly labels: readonly Child[]; readonly at: number; readonly tone: Tone }) {
  const last = p.labels.length - 1
  return (
    <table {...T}>
      <tbody>
        <tr>
          {p.labels.map((label, i) => (
            <td width={`${Math.floor(100 / p.labels.length)}%`} valign="top" style={{ padding: i === last ? "0" : "0 4px 0 0" }}>
              <table {...T} style={{ borderCollapse: "separate" }}>
                <tbody>
                  <tr>
                    <td
                      height="5"
                      style={{
                        height: "5px",
                        lineHeight: "5px",
                        fontSize: "1px",
                        borderRadius: "3px",
                        backgroundColor: role(i <= p.at ? onFill(p.tone) : track(p.tone)),
                      }}
                    >
                      &nbsp;
                    </td>
                  </tr>
                </tbody>
              </table>
              <P step="caption" top={8} bold={i === p.at} tone={onFill(p.tone)}>
                {label}
              </P>
            </td>
          ))}
        </tr>
      </tbody>
    </table>
  )
}

/** A link in running text: the theme's link colour, underlined, bold. */
export function A(p: { readonly href: TextValue; readonly children?: Child }) {
  return (
    <a href={p.href} target="_blank" rel="noopener" style={{ color: role("link"), textDecoration: "underline", fontWeight: 700 }}>
      {p.children}
    </a>
  )
}

/** The white button on the coloured panel, its label in the panel's colour. */
function PanelButton(p: { readonly tone: Tone; readonly href: TextValue; readonly children?: Child }) {
  return (
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style={{ borderCollapse: "separate" }}>
      <tbody>
        <tr>
          <td style={{ backgroundColor: role("inverseInk"), borderRadius: "10px", msoPaddingAlt: "14px 26px" }}>
            <a
              href={p.href}
              target="_blank"
              rel="noopener"
              style={{ display: "inline-block", padding: "14px 26px", ...font("button"), color: role(fill(p.tone)), textDecoration: "none" }}
            >
              {p.children}
            </a>
          </td>
        </tr>
      </tbody>
    </table>
  )
}

interface PanelProps {
  readonly tone: Tone
  /** Top right, beside the wordmark: "Order EFY-HVX2AE", "Sign in". */
  readonly right?: Child
  /** The short line above the fact: "Order confirmed". */
  readonly eyebrow: Child
  /** The one fact, as the email's only h1: "Your order is in", "It's here", "482917". */
  readonly fact: Child
  /** End the fact with a full stop (words, times); not for codes or amounts. */
  readonly dot?: boolean
  /** The headline's quieter second half, after the fact: "Today, 4 pm – 6 pm." */
  readonly more?: Child
  /** Set the fact as a one-time code. */
  readonly code?: boolean
  /** One or two sentences under the fact. */
  readonly line?: Child
  /** The order's progress: four labels and the one it is at. */
  readonly steps?: readonly Child[]
  readonly at?: number
  readonly href?: TextValue
  readonly cta?: Child
  /** More content on the panel, after the line (before the steps): the order's photos. */
  readonly children?: Child
}

/** The coloured panel every email opens with. */
export function Panel(p: PanelProps) {
  const on = onFill(p.tone)
  return (
    <table {...T} style={{ borderCollapse: "separate" }}>
      <tbody>
        <tr>
          <td style={{ backgroundColor: role(fill(p.tone)), borderRadius: "20px", padding: "28px 28px 32px" }}>
            <table {...T}>
              <tbody>
                <tr>
                  <td valign="middle" style={{ padding: "0 0 56px" }}>
                    <P step="wordmark" tone={on} bold>
                      effy.
                    </P>
                  </td>
                  <td valign="middle" style={{ padding: "0 0 56px" }}>
                    {p.right !== undefined && (
                      <P step="bodySm" tone={on} align="end">
                        {p.right}
                      </P>
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
            <P step="bodySm" tone={on} bold>
              {p.eyebrow}
            </P>
            <P as="h1" step={p.code ? "otp" : "display"} tone={on} top={10}>
              {p.fact}
              {p.dot && "."}
              {p.more !== undefined && (
                <>
                  {" "}
                  <span style={{ opacity: 0.72 }}>{p.more}</span>
                </>
              )}
            </P>
            {p.line !== undefined && (
              <P step="lead" tone={on} top={14}>
                {p.line}
              </P>
            )}
            {p.children !== undefined && (
              <>
                <Gap h={28} />
                {p.children}
              </>
            )}
            {p.steps && (
              <>
                <Gap h={28} />
                <Steps labels={p.steps} at={p.at ?? 0} tone={p.tone} />
              </>
            )}
            {p.href !== undefined && (
              <>
                <Gap h={28} />
                <PanelButton tone={p.tone} href={p.href}>
                  {p.cta}
                </PanelButton>
              </>
            )}
          </td>
        </tr>
      </tbody>
    </table>
  )
}

/** A section's label over an ink rule: "Receipt". */
export function Section(p: { readonly children?: Child }) {
  return (
    <>
      <P as="h2" step="caption" tone="mutedInk" bold cls="ek-section">
        <span style={{ textTransform: "uppercase", letterSpacing: "1.2px" }}>{p.children}</span>
      </P>
      <Gap h={10} />
      <Rule strong />
    </>
  )
}

/** A small label over its value. */
export function Detail(p: { readonly label: Child; readonly children?: Child; readonly top?: number }) {
  return (
    <>
      <P step="bodySm" tone="mutedInk" top={p.top}>
        {p.label}
      </P>
      <P top={2}>{p.children}</P>
    </>
  )
}

/** A receipt line: a label and an amount over a hairline; `strong` for the total, which has none. */
export function MoneyRow(p: { readonly label: Child; readonly amount: Child; readonly strong?: boolean }) {
  return (
    <>
      <table {...T}>
        <tbody>
          <tr>
            <td valign="bottom" style={{ padding: p.strong ? "18px 0 0" : "13px 0" }}>
              <P step={p.strong ? "h2" : "body"} tone={p.strong ? "ink" : "mutedInk"} bold={p.strong}>
                {p.label}
              </P>
            </td>
            <td align={side("end")} valign="bottom" style={{ padding: p.strong ? "18px 0 0" : "13px 0", whiteSpace: "nowrap" }}>
              <P step={p.strong ? "h2" : "body"} tone={p.strong ? "ink" : "mutedInk"} align="end" bold={p.strong}>
                {p.amount}
              </P>
            </td>
          </tr>
        </tbody>
      </table>
      {!p.strong && <Rule />}
    </>
  )
}

/** One line of an order over a hairline: its picture when it has one, name, a quiet second line, an amount at the end. */
export function ItemRow(p: { readonly image?: MaybePlaceholder<string>; readonly name: Child; readonly sub?: Child; readonly amount?: Child }) {
  return (
    <>
      <table {...T}>
        <tbody>
          <tr>
            {p.image !== undefined && (
              <If when={p.image}>
                {(src) => (
                  <td width="70" valign="middle" style={{ padding: "12px 14px 12px 0" }}>
                    <img src={src} alt="" width="56" height="56" style={{ display: "block", border: "0", borderRadius: "10px" }} />
                  </td>
                )}
              </If>
            )}
            <td valign="middle" style={{ padding: "13px 12px 13px 0" }}>
              <P>{p.name}</P>
              {p.sub !== undefined && (
                <P step="bodySm" tone="mutedInk" top={2}>
                  {p.sub}
                </P>
              )}
            </td>
            {p.amount !== undefined && (
              <td align={side("end")} valign="top" style={{ padding: "13px 0", whiteSpace: "nowrap" }}>
                <P align="end">{p.amount}</P>
              </td>
            )}
          </tr>
        </tbody>
      </table>
      <Rule />
    </>
  )
}

type Photo = { name: string; imageUrl: string }

/** Up to four of the order's product pictures in a row, on the panel. They shrink to fit a phone. */
export function Photos(p: { readonly of: ListPlaceholder<Photo> | MaybePlaceholder<readonly Photo[]> }) {
  return (
    <table {...T}>
      <tbody>
        <tr>
          <Each of={p.of}>
            {(photo) => (
              <td width="25%" valign="top" style={{ padding: "0 10px 0 0" }}>
                <img
                  src={photo.imageUrl}
                  alt={photo.name}
                  width="96"
                  height="96"
                  style={{ display: "block", border: "0", borderRadius: "14px", width: "100%", maxWidth: "96px", height: "auto" }}
                />
              </td>
            )}
          </Each>
          <td>&nbsp;</td>
        </tr>
      </tbody>
    </table>
  )
}

/** Someone's own words, on a quiet panel. */
export function Quote(p: { readonly children?: Child }) {
  return (
    <table {...T} style={{ borderCollapse: "separate" }}>
      <tbody>
        <tr>
          <td style={{ backgroundColor: role("muted"), borderRadius: "12px", padding: "16px 18px" }}>{p.children}</td>
        </tr>
      </tbody>
    </table>
  )
}

/** The foot of every email, on a quiet band: help, why they got it, who sent it and from where. */
export function Foot(p: { readonly help: Child; readonly why: Child; readonly sender: Child; readonly address: Child }) {
  return (
    <>
      <Gap h={36} />
      <table {...T} style={{ borderCollapse: "separate" }}>
        <tbody>
          <tr>
            <td style={{ backgroundColor: role("muted"), borderRadius: "20px", padding: "24px 28px 28px" }}>
              <P step="h3" tone="subtleInk" bold>
                effy.
              </P>
              <P step="footer" tone="mutedInk" top={12} cls="ek-footer-help">
                {p.help}
              </P>
              <P step="footer" tone="mutedInk" top={8} cls="ek-footer-reason">
                {p.why}
              </P>
              <P step="footer" tone="mutedInk" top={8} cls="ek-footer-sender">
                {p.sender}
              </P>
              <P step="footer" tone="mutedInk" cls="ek-footer-address">
                {p.address}
              </P>
            </td>
          </tr>
        </tbody>
      </table>
    </>
  )
}
