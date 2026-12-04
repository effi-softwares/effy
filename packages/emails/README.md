# @effy/emails

Every email the platform sends, built with [email-kit](https://email-kit.dev) (`@email-kit/*` 1.1.0).

- `templates/<id>/template.tsx` - one email: its schema (zod), fixtures, subject, preheader and body.
  `messages.en.json` beside it holds every word.
- `templates/_shared/` - the design ("all in the colour", 2026-12-04): every email opens on one coloured panel.
  Blue = in progress, green = done or good news, rose = a problem, black = security and the account.
- `templates/_generated/` - the compiled module. **Committed**; `make email-check` fails when it drifts.
- `src/` - the sending policy per template (`catalog.ts`), `render()` per audience, and `sendEmail()` through SES.

```sh
make email-gen       # compile after changing a template, its messages or tokens.css
make email-check     # every email-kit check: drift, contrast, size, accessibility, legal footer, text part
make email-preview   # render every fixture into preview/index.html
```

Rules the checks hold:

- Data can only be placed, never computed with: format money and dates in the service, and use `If`, `Unless`,
  `Each` (or an ICU `select` on an enum) for anything conditional.
- ⚠ Every one-time code (the six `auth-*-code` emails) STARTS the subject on purpose: phones offer a code above the
  keyboard only from the new-mail notification (operator, 2026-12-04). So `code` is never marked `secret`. No other
  secret (a link with a token) may be in a subject.
- Pictures are JPEG, PNG or GIF: product and message pictures use the media worker's email copies
  (`emailPictureAddress` in `@effy/edge-shared`), never the WebP renditions.
- Cognito-sent code emails take `code: "{####}"` and must stay under 20,000 characters.
- ⚠ email-kit 1.1.0 cannot read a sender value (`sender.productName`, …) inside an `If` over an object: it fails at
  send time. Pass it outside the section.
- The postal address in `email-kit.config.ts` is a placeholder until Effy's real address is known.
