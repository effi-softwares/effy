#!/usr/bin/env node
/**
 * `make licences` (128 amendment A) - each app's open-source licences document, made from what the app is built with:
 *
 *   - Android: the app's release runtime classpath (Gradle), each component's licence read from its published POM (Google's
 *     Maven repository, then Maven Central; a POM without one is followed to its parent);
 *   - iPhone: the Swift packages in the app's Package.resolved, each licence from `swiftPackages` in licences.json.
 *
 * Every licence goes through src/licences/licences.json: one it does not list stops the run and nothing is written, so a
 * new licence is a decision, never a guess. Writes `documents/<slug>/v1.md` per app (the effective date moves only when
 * the list changes) and src/licences/inputs.lock.json, which legal:check holds the dependency files to. Then run
 * `legal:gen` (the Makefile target does both).
 *
 * Needs the network and each app's Gradle build: an operator step before a store build, never part of a check.
 */
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

import { DOCS, LICENCE_APPS, LICENCE_LOCK_PATH, LICENCES_DIR, REPO, emitLicenceLock } from "./build.mjs"

const config = JSON.parse(readFileSync(join(LICENCES_DIR, "licences.json"), "utf8"))
const REPOSITORIES = ["https://dl.google.com/dl/android/maven2", "https://repo1.maven.org/maven2"]
const problems = []

/** `group:artifact:version` of every component the Android app ships (constraints and unresolved entries left out). */
function androidComponents(appDir) {
  const out = execFileSync("./gradlew", ["-q", ":androidApp:dependencies", "--configuration", "releaseRuntimeClasspath"], {
    cwd: join(REPO, appDir),
    encoding: "utf8",
    maxBuffer: 64 << 20,
  })
  const coords = new Set()
  for (const line of out.split("\n")) {
    if (/\((c|n)\)\s*$/.test(line) || line.includes("FAILED")) continue
    const m = /--- ([^\s:]+):([^\s:]+):(\S+)(?: -> (\S+))?/.exec(line)
    if (!m) continue
    const version = m[4] ?? m[3]
    if (version.includes("{")) continue
    coords.add(`${m[1]}:${m[2]}:${version}`)
  }
  if (coords.size === 0) throw new Error(`${appDir}: Gradle listed no runtime components - is the build healthy?`)
  return [...coords].sort()
}

const poms = new Map()
function pom(group, artifact, version) {
  const key = `${group}:${artifact}:${version}`
  if (!poms.has(key)) {
    poms.set(
      key,
      (async () => {
        for (const repo of REPOSITORIES) {
          const res = await fetch(`${repo}/${group.replaceAll(".", "/")}/${artifact}/${version}/${artifact}-${version}.pom`)
          if (res.ok) return res.text()
        }
        return null
      })(),
    )
  }
  return poms.get(key)
}

const tag = (xml, name) => new RegExp(`<${name}>\\s*([\\s\\S]*?)\\s*</${name}>`).exec(xml)?.[1]

/** The POM's licences as `{ name, url }`, following parents; null when no POM is found. */
async function pomLicences(group, artifact, version, depth = 0) {
  const xml = await pom(group, artifact, version)
  if (!xml) return null
  const found = [...xml.matchAll(/<license>([\s\S]*?)<\/license>/g)].map((m) => ({ name: tag(m[1], "name") ?? "", url: tag(m[1], "url") ?? "" }))
  if (found.length) return found
  const parent = /<parent>([\s\S]*?)<\/parent>/.exec(xml)?.[1]
  if (parent && depth < 6) return pomLicences(tag(parent, "groupId"), tag(parent, "artifactId"), tag(parent, "version"), depth + 1)
  return []
}

function licenceId(name, url, where) {
  const n = name.trim().toLowerCase()
  const id = config.names[`${n}|${url.trim().toLowerCase()}`] ?? config.names[n]
  if (!id || !config.licences[id]) {
    problems.push(`${where}: licence "${name}" (${url}) is not in src/licences/licences.json - decide what it is and add it`)
    return null
  }
  return id
}

async function androidByLicence(appDir) {
  const coords = androidComponents(appDir)
  /** licence id → group → [artifact, version][] */
  const byLicence = new Map()
  const queue = [...coords]
  await Promise.all(
    Array.from({ length: 16 }, async () => {
      while (queue.length) {
        const coord = queue.shift()
        const [group, artifact, version] = coord.split(":")
        const licences = await pomLicences(group, artifact, version)
        if (licences === null) problems.push(`${coord}: no POM in Google's Maven repository or Maven Central`)
        else if (licences.length === 0) problems.push(`${coord}: its POM names no licence`)
        for (const l of licences ?? []) {
          const id = licenceId(l.name, l.url, coord)
          if (!id) continue
          if (!byLicence.has(id)) byLicence.set(id, new Map())
          const groups = byLicence.get(id)
          if (!groups.has(group)) groups.set(group, [])
          groups.get(group).push([artifact, version])
        }
      }
    }),
  )
  return byLicence
}

function swiftByLicence(appDir) {
  const resolved = JSON.parse(
    readFileSync(join(REPO, appDir, "iosApp/iosApp.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved"), "utf8"),
  )
  const byLicence = new Map()
  for (const pin of resolved.pins ?? []) {
    const id = config.swiftPackages[pin.identity]
    if (!id || !config.licences[id]) {
      problems.push(`${appDir} Swift package ${pin.identity}: not in swiftPackages in src/licences/licences.json - read its licence and add it`)
      continue
    }
    if (!byLicence.has(id)) byLicence.set(id, [])
    byLicence.get(id).push([pin.identity, pin.state?.version ?? pin.state?.revision?.slice(0, 12) ?? ""])
  }
  return byLicence
}

/** Licences in a fixed order: those with a text first (as listed), then companies' own terms. */
const licenceOrder = (ids) => Object.keys(config.licences).filter((id) => ids.has(id))

function licenceIntro(id) {
  const l = config.licences[id]
  return l.url ? `Provided under the company's own terms: [${l.title}](${l.url}).` : `The licence text is at the end of this page.`
}

function body(appName, android, swift) {
  const lines = [
    `The ${appName} app is built with open-source software, and with software development kits from Google, each under`,
    `the licence named below. This list is made from the app's own build, so it names what this version of the app`,
    `includes.`,
    ``,
    `## In the Android app`,
  ]
  for (const id of licenceOrder(new Set(android.keys()))) {
    lines.push(``, `### ${config.licences[id].title}`, ``, licenceIntro(id), ``)
    const groups = [...android.get(id).entries()].sort(([a], [b]) => a.localeCompare(b))
    for (const [group, artifacts] of groups) {
      const sorted = [...artifacts].sort(([a], [b]) => a.localeCompare(b))
      const versions = new Set(sorted.map(([, v]) => v))
      const list =
        versions.size === 1
          ? `${sorted.map(([a]) => a).join(", ")} (${[...versions][0]})`
          : sorted.map(([a, v]) => `${a} ${v}`).join(", ")
      lines.push(`- **${group}** - ${list}`)
    }
  }
  lines.push(``, `## In the iPhone app`, ``, `The iPhone app also includes the Kotlin libraries above that the app's shared code uses.`)
  for (const id of licenceOrder(new Set(swift.keys()))) {
    lines.push(``, `### ${config.licences[id].title}`, ``, licenceIntro(id), ``)
    for (const [name, version] of [...swift.get(id)].sort(([a], [b]) => a.localeCompare(b))) lines.push(`- **${name}** ${version}`)
  }
  const texts = licenceOrder(new Set([...android.keys(), ...swift.keys()])).filter((id) => config.licences[id].text)
  lines.push(``, `## Licence texts`)
  for (const id of texts) {
    const text = readFileSync(join(LICENCES_DIR, "texts", config.licences[id].text), "utf8").trim()
    lines.push(``, `### ${config.licences[id].title}`, ``, text)
  }
  return lines.join("\n") + "\n"
}

function today() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}

/** The document, keeping its date unless the list changed (a production publish needs a new date for new wording). */
function documentFile(slug, text) {
  const path = join(DOCS, slug, "v1.md")
  let effectiveDate = today()
  if (existsSync(path)) {
    const old = /^---\n[\s\S]*?effectiveDate: (\S+)[\s\S]*?\n---\n\n([\s\S]*)$/.exec(readFileSync(path, "utf8"))
    if (old && old[2] === text) effectiveDate = old[1]
  }
  return { path, content: `---\ntitle: Open-source licences\nversion: v1\neffectiveDate: ${effectiveDate}\nstatus: current\n---\n\n${text}` }
}

const files = []
for (const app of Object.values(LICENCE_APPS)) {
  console.log(`licences: reading ${app.dir} (Gradle, then each component's POM)…`)
  const android = await androidByLicence(app.dir)
  const swift = swiftByLicence(app.dir)
  files.push(documentFile(app.slug, body(app.appName, android, swift)))
}
if (problems.length) {
  console.error(`licences: nothing written:\n  ${[...new Set(problems)].join("\n  ")}`)
  process.exit(1)
}
for (const f of files) {
  mkdirSync(join(f.path, ".."), { recursive: true })
  writeFileSync(f.path, f.content)
  console.log(`licences: wrote ${f.path.slice(REPO.length + 1)}`)
}
writeFileSync(LICENCE_LOCK_PATH, emitLicenceLock())
console.log(`licences: recorded the dependency files in ${LICENCE_LOCK_PATH.slice(REPO.length + 1)} - now run legal:gen`)
