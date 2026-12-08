# Contract: links inside a document

One function in mobile-kit, `legalLinkTarget(href, slugsInSet, webSiteHost)`, used by `LegalDocumentBody` and
`LegalLinksText` in both apps. Table-tested in `packages/mobile-kit/commonTest`.

| `href` | Slug in this app's set? | Target |
|---|---|---|
| `/legal/<slug>` (optionally `#…` / `?…`, ignored) | yes | **In the app**: open that document |
| `/driver-handbook` | yes (driver app) | **In the app**: `driver-handbook` |
| `/legal/<slug>` or `/driver-handbook` | no (the other audience's, or unknown) | **Browser**: `https://<WEB_SITE_HOST><href>` |
| `/legal`, `/legal/` | - | **In the app**: the documents list (customer app); browser in the driver app, which has no list |
| `/legal/privacy`, `/legal/terms` (the website's short addresses) | - | as `privacy-policy` / `terms-of-service` |
| `https://…`, `http://…` | - | **Browser** |
| `mailto:…` | - | **Mail app** |
| anything else | - | nothing (the text is still shown, not as a link) |

Rules:

- A document opened from a link is pushed onto the current navigation; Back returns to the document it came from.
- On the driver sign-in screen (no signed-in navigation), documents open in the page shown over sign-in, and links
  between them push within that page.
