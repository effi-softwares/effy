# Contract: `make legal-docs`

```
make legal-docs-check              # every check below except git and AWS; safe anywhere (CI, pre-commit)
make legal-docs ENV=<dev|prod>     # OPERATOR (prod); dev also runs from .github/workflows/legal-documents.yml
```

Both run `pnpm --filter @effy/edge-ops exec tsx src/publish-legal-documents.ts check | publish --env <env> [--ci]`.

## Refusals

When any refusal applies, nothing is uploaded, the command exits non-zero, and **every** problem is listed, each
naming its document.

| # | Condition | Message names |
|---|---|---|
| 1 | `legal:check` fails: integrity (manifest and directories, front matter), stale generated files, or a link to an unknown document. Used for these only; it stops at its first failure, which is listed. | the check's message |
| 2 | `ENV=prod` and a **current** body contains an unfilled `[UPPER_SNAKE]` gap. Scanned by the publish itself, per document; superseded versions are not scanned. | each gap and its document |
| 3 | A current body has a line outside the Markdown subset (`parseMarkdown` throws) | the document and the line |
| 4 | `packages/legal-content/src` has uncommitted changes | the files |
| 5 | After `git fetch origin <branch>`, `git diff --quiet HEAD origin/<branch> -- packages/legal-content/src` fails. `<branch>` is the environment's website branch, from SSM `/effy/<env>/web/deploy_branch`. | the branch and the differing files |
| 6 | The published set has a slug the new set lacks | the slug |
| 7 | A document's version number is lower than the published one | the slug, both versions |
| 8 | A set is over 256 KB | the audience and its size |
| 9 | The audience of a document is not `customer` or `driver` | the document |
| 10 | `ENV=prod` and a document's body differs from the published one while its version **and** effective date are unchanged | the slug: "a production wording change needs a new version or effective date" |

**Which runs skip which:**
- `legal-docs-check` skips 4–7 and 10, which need git state or the published set.
- `--ci` (the dev workflow) skips 4 and 5: it runs on the pushed commit of the website branch.

## Publishing (after every check passes)

1. Read the SSM parameters `/effy/<env>/media/bucket` and `/effy/<env>/media/distribution_id`. The second was renamed
   from `/effy/<env>/app_updates/distribution_id`; `publish-app-updates.ts` reads the new name too.
2. Read the published `legal-documents/customer.json` and `driver.json`, with their ETags. If one is absent, that's
   a first publish: there's nothing to compare, and the published revision counts as 0.
3. Build each set with `buildPublishedSet`. **Per audience:** `revision = max(published.revision + 1,
   floor(now / 1000))`. That's a Long, and it stays above anything a phone holds even after the bucket is
   recreated. `commit` = HEAD.
4. Put each file (`application/json`, `Cache-Control: public, max-age=60`, metadata `commit=<sha>`) as a
   **conditional write**: `--if-match <ETag read in step 2>`, or `--if-none-match "*"` for a first publish. If
   either put fails its condition, stop with "another publish ran - run again". A file already written is valid
   on its own: each app reads one file, so there's no mixed set.
5. Invalidate `/legal-documents/*` once.
6. Print, per audience: revision, commit, document count, the slugs whose version or wording changed since the
   published set, and the `curl -sI` line to check it.

A run with no change in either set still publishes a new revision with the same bodies. That's harmless, and it
lets an operator re-push after a failed invalidation.

## The dev workflow

`.github/workflows/legal-documents.yml`.
- **Triggers:** a push to the dev website branch (`dev`) with a change under `packages/legal-content/**`, or a manual
  run.
- **Concurrency:** group `legal-documents-dev`, no cancel.
- **Set-up:** `pnpm/action-setup@v4` and `actions/setup-node@v4` (Node 22).
- **Credentials:** it assumes `vars.LEGAL_PUBLISH_ROLE_DEV` through GitHub OIDC
  (`aws-actions/configure-aws-credentials@v4`), with `aws-region: ${{ vars.AWS_REGION_DEV }}`.
- **Publish:** it runs `publish --env dev --ci`.
- **Failure:** a missing variable or a refusal fails the run loudly and publishes nothing.
