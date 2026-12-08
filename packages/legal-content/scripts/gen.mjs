#!/usr/bin/env node
/**
 * legal:gen - canonical Markdown → committed generated files: the website's TS, each app's built-in published set (128),
 * the Kotlin copy of the parser fixtures, and the marketing consent wording.
 */
import { writeFileSync, existsSync, mkdirSync } from "node:fs"
import { dirname } from "node:path"
import {
  buildDocuments,
  emitTs,
  TS_PATH,
  buildConsent,
  emitConsentTs,
  emitConsentKotlin,
  CONSENT_TS_PATH,
  CONSENT_KT_PATH,
  BUILT_IN_SET_PATHS,
  emitBuiltInSet,
  MARKDOWN_FIXTURE_KT_PATH,
  emitMarkdownFixtureKotlin,
} from "./build.mjs"

const write = (path, text) => {
  if (!existsSync(dirname(path))) mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
}

const built = buildDocuments()
write(TS_PATH, emitTs(built))
for (const [audience, path] of Object.entries(BUILT_IN_SET_PATHS)) write(path, emitBuiltInSet(audience, built))
write(MARKDOWN_FIXTURE_KT_PATH, emitMarkdownFixtureKotlin())
const consent = buildConsent()
write(CONSENT_TS_PATH, emitConsentTs(consent))
write(CONSENT_KT_PATH, emitConsentKotlin(consent))
console.log(
  `legal:gen - emitted ${built.length} documents (TS + both apps' built-in sets), the parser fixtures and the marketing consent wording.`,
)
