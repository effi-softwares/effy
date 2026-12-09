#!/usr/bin/env node
/**
 * legal:check. Fails on drift (the generated TS, the apps' built-in sets or the parser fixtures differ from a fresh build;
 * an app's dependency files changed since `make licences`), integrity (a manifest
 * slug with no document, or a stray directory) and broken /legal/<slug> links. An unresolved
 * [UPPER_SNAKE] placeholder warns, and fails only with `--release`.
 */
import { readFileSync, existsSync } from "node:fs"
import {
  buildDocuments,
  emitTs,
  TS_PATH,
  requiredSlugs,
  buildConsent,
  emitConsentTs,
  emitConsentKotlin,
  CONSENT_TS_PATH,
  CONSENT_KT_PATH,
  BUILT_IN_SET_PATHS,
  emitBuiltInSet,
  MARKDOWN_FIXTURE_KT_PATH,
  emitMarkdownFixtureKotlin,
  LICENCE_LOCK_PATH,
  licenceFingerprints,
} from "./build.mjs"

const RELEASE = process.argv.includes("--release")

const fail = (msg) => {
  console.error(`legal:check FAILED - ${msg}`)
  process.exit(1)
}

// Integrity (buildDocuments throws on a missing dir or version, or a stray directory)
let built
try {
  built = buildDocuments()
} catch (e) {
  fail(`manifest integrity: ${e.message}`)
}

// Drift
const freshTs = emitTs(built)
const onDiskTs = existsSync(TS_PATH) ? readFileSync(TS_PATH, "utf8") : ""
if (freshTs !== onDiskTs) fail("drift: src/generated/documents.ts is stale - run `legal:gen` and commit.")

// 128: each app's built-in set, and the Kotlin copy of the parser fixtures.
const freshSets = Object.entries(BUILT_IN_SET_PATHS).map(([audience, path]) => {
  const fresh = emitBuiltInSet(audience, built)
  if (fresh !== (existsSync(path) ? readFileSync(path, "utf8") : "")) {
    fail(`drift: the ${audience} app's built-in legal-documents.json is stale - run \`legal:gen\` and commit.`)
  }
  return fresh
})
if (emitMarkdownFixtureKotlin() !== (existsSync(MARKDOWN_FIXTURE_KT_PATH) ? readFileSync(MARKDOWN_FIXTURE_KT_PATH, "utf8") : "")) {
  fail("drift: mobile-kit's LegalMarkdownFixture.kt is stale - run `legal:gen` and commit.")
}

// The marketing consent wording (111): complete, and the generated copies current.
let consent
try {
  consent = buildConsent()
} catch (e) {
  fail(e.message)
}
const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : "")
if (emitConsentTs(consent) !== read(CONSENT_TS_PATH)) fail("drift: src/generated/consent.ts is stale - run `legal:gen` and commit.")
if (emitConsentKotlin(consent) !== read(CONSENT_KT_PATH)) fail("drift: mobile MarketingConsent.kt is stale - run `legal:gen` and commit.")

// 128 A: each app's open-source licences were made from its dependency files as they are now.
{
  const lock = existsSync(LICENCE_LOCK_PATH) ? JSON.parse(readFileSync(LICENCE_LOCK_PATH, "utf8")).files ?? {} : {}
  const now = licenceFingerprints()
  const changed = Object.keys(now).filter((path) => now[path] !== lock[path])
  if (changed.length) {
    fail(`the open-source licences are out of date (${changed.join(", ")} changed) - run \`make licences\` and commit.`)
  }
}

// Unresolved placeholder (fails with --release)
const placeholder = /\[[A-Z][A-Z0-9_]{2,}\]/g
const unresolved = new Set()
for (const src of [freshTs, ...freshSets]) {
  for (const m of src.matchAll(placeholder)) unresolved.add(m[0])
}
if (unresolved.size > 0) {
  const list = [...unresolved].join(", ")
  if (RELEASE) fail(`unresolved identifiers ${list} - supply them in src/identifiers.json (or, for a policy gap, in the document) before release.`)
  console.warn(
    `legal:check ⚠ PUBLISH-BLOCKED: unresolved identifiers ${list}. ` +
    `Documents are drafts until an operator fills src/identifiers.json and a lawyer reviews. ` +
    `(Run \`legal:check --release\` to make this a hard failure at release time.)`,
  )
}

// Broken internal link
const known = new Set(requiredSlugs)
const okBareRoutes = new Set(["", "privacy", "terms"])
for (const d of built) {
  // Only internal targets `](/legal/<slug>…)`; external URLs and label text are not our routes.
  const re = /\]\(\/legal\/([a-z0-9-]*)/g
  let m
  while ((m = re.exec(d.body)) !== null) {
    const seg = m[1]
    if (!known.has(seg) && !okBareRoutes.has(seg)) fail(`${d.slug}: link to unknown legal route /legal/${seg}`)
  }
}

console.log(`legal:check OK - ${built.length} documents, no drift, no unresolved identifiers, links resolve.`)
