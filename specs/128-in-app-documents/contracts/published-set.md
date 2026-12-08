# Contract: the published set

`https://media.<zone>/legal-documents/<audience>.json`. Written only by `make legal-docs` (and, in dev, the
`legal-documents` workflow running the same code). Read by the customer app (`customer.json`) and the driver app
(`driver.json`). The same shape is built into each app as `composeResources/files/legal-documents.json`, with
`revision: 0` and `commit: null`.

## Shape

```json
{
  "format": 1,
  "audience": "driver",
  "revision": 7,
  "commit": "5299055e1c2a…",
  "documents": [
    {
      "slug": "driver-privacy",
      "title": "Driver Privacy Notice",
      "category": "legal",
      "order": 11,
      "version": "v1",
      "effectiveDate": "2026-12-08",
      "body": "This notice is for the people who deliver for Effy …"
    }
  ]
}
```

| Field | Rule |
|---|---|
| `format` | Integer. `1` for this contract. An app ignores a file whose `format` it does not know (reason `unknown_format`) and keeps what it holds. A change that older apps cannot read raises it. |
| `audience` | `customer` or `driver`; must equal the file's name. An app ignores a file for the other audience (`wrong_audience`). |
| `revision` | Long. `0` for the built-in copy. Per audience, each publish writes `max(published + 1, publish time in Unix seconds)`. An app replaces its held set only with a higher one. |
| `commit` | The git commit published, or `null` for the built-in copy. Informational; apps do not read it. |
| `documents` | Every document of the audience, sorted by `order`. Never empty. |
| `slug` | Stable short name (`[a-z0-9-]+`), unique in the set. Never removed by a publish. |
| `title` | The current version's title. |
| `category` | `legal` \| `info` \| `guide`. An unknown category is listed under the app's last group rather than dropped. |
| `order` | Integer; list order. |
| `version` | `v<N>`. N never decreases for a slug between publishes. In production a wording change raises N or the effective date (refusal 10). |
| `effectiveDate` | `yyyy-mm-dd`. |
| `body` | The current version's Markdown in the constrained subset (`packages/legal-content/src/markdown.ts`), identifiers already filled. |

Unknown extra fields are ignored by the apps (forward compatible within `format: 1`).

## Serving

- Cache: 60 s at the edge and in the app (`Cache-Control: public, max-age=60`, 121's policies); the publish
  invalidates `/legal-documents/*`.
- The app sends `If-None-Match` with the saved ETag; an unchanged file answers 304 with no body.
- No cookie, header or query string identifies the person. The address is the same for everyone. The apps read it with a plain client (`HttpClient(httpEngine())`) that carries no sign-in token.

## Size

A set over 256 KB (uncompressed) is refused by the publish.
