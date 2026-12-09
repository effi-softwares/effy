// The email-kit project (https://email-kit.dev) behind every email Effy sends. `make email-gen` compiles it into
// templates/_generated (committed; `make email-check` fails when it drifts).
import { defineConfig } from "@email-kit/core"

export default defineConfig({
  root: "templates",
  out: "templates/_generated",
  importPath: "@effy/emails",
  locales: { default: "en", list: ["en"] },
  sender: {
    // Per audience: "Effy", "Effy Driver", "Effy Shop", "Effy Back-Office" (src/audience.ts).
    productName: { runtime: true },
    // The reply address for the audience: MAIL_REPLY_TO, or MAIL_REPLY_TO_INTERNAL for staff (src/config.ts).
    supportEmail: { runtime: true },
    // ⚠ A PLACEHOLDER, given by the operator on 2026-12-04 until Effy's real address is known. Marketing and
    // consent emails must show a postal address (Spam Act; `legal.postal-address`). Replace it before launch.
    postalAddress: "Effy shopping, ABC street, VIC",
  },
  theme: {
    // The platform's one token file. Colours below are the email's own choices: every fill carries white text at
    // WCAG AA (4.5:1), so the fills are a shade darker than the apps' (which hold white at 3:1).
    source: "../design-system/src/tokens.css",
    radius: 12,
    roles: {
      "action.primary.fill": "{primary-fill}",
      "action.primary.border": "{primary-fill}",
      "action.primary.label": "#ffffff",
      link: { light: "{primary-fill}", dark: "#93c5fd" },
      brand: "#047857",
      // In progress: blue-600, its track blue-800.
      "status.info.fill": "#2563eb",
      "status.info.onFill": "#ffffff",
      "status.info.border": "#1e40af",
      "status.info.surface": { light: "#eff6ff", dark: "#172554" },
      "status.info.ink": { light: "#1d4ed8", dark: "#93c5fd" },
      // Done and good news: emerald-700, its track emerald-900.
      "status.success.fill": "#047857",
      "status.success.onFill": "#ffffff",
      "status.success.border": "#064e3b",
      "status.success.surface": { light: "#ecfdf5", dark: "#022c22" },
      "status.success.ink": { light: "#047857", dark: "#6ee7b7" },
      // A problem: rose-700, its track rose-900.
      "status.error.fill": "#be123c",
      "status.error.onFill": "#ffffff",
      "status.error.border": "#881337",
      "status.error.surface": { light: "#fff1f2", dark: "#4c0519" },
      "status.error.ink": { light: "#be123c", dark: "#fda4af" },
      // Not used by any email; set so the theme's own checks pass.
      "status.warning.fill": "#b45309",
      "status.warning.onFill": "#ffffff",
      "action.destructive.fill": "#be123c",
      "action.destructive.border": { light: "#be123c", dark: "#fb7185" },
      "action.destructive.label": "#ffffff",
      "action.secondary.border": "#71717a",
      "action.secondary.fill": { light: "#f5f5f5", dark: "{secondary}" },
      // Quiet panels and picture wells: neutral-100 (zinc-100 carries a tint).
      muted: { light: "#f5f5f5", dark: "{muted}" },
      codeSurface: { light: "#f5f5f5", dark: "{muted}" },
      // Around the email: plain white (the tokens' zinc-100 carries a tint some clients exaggerate).
      pageGround: { light: "#ffffff", dark: "{background}" },
      // Security and account: Effy black (zinc-950; zinc-800 in dark so the panel still shows), its track zinc-700.
      inverse: { light: "#09090b", dark: "#27272a" },
      inverseInk: "#ffffff",
      strongBorder: "#3f3f46",
    },
    typography: {
      stacks: { sans: ["Geist", "Helvetica Neue", "Helvetica", "Arial", "sans-serif"] },
      scale: {
        display: { sizePx: 40, lineHeightPx: 44, letterSpacingPx: -1.2 },
        otp: { sizePx: 56, lineHeightPx: 64, letterSpacingPx: 6, stack: "sans" },
        wordmark: { sizePx: 22, lineHeightPx: 26, letterSpacingPx: -0.6 },
      },
    },
  },
  checks: {
    "tokens.midtone": {
      level: "off",
      reason: "The coloured panel IS the design (2026-12-04): its fills are mid-tones on purpose, each with white text at AA in both modes.",
    },
  },
})
