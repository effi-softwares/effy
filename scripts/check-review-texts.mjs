#!/usr/bin/env node
// 129: the four store review texts (docs/store-submission/review/). Fails when one is missing, when its paste part is
// over the store's limit (Apple's Notes: 4,000 bytes), when it carries any email address (the account goes in the
// store's sign-in fields, never in the text), or any six-digit run (a review code or a password-like number).
// Amendment B: a text names only its own review set - a driver text names its set's shop, and no text names the other
// set's shop or people. The names are read from REVIEW_SETS / REVIEW_ACCOUNTS (packages/shared-types).
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../docs/store-submission/review");
const FILES = { "driver-apple.md": 4000, "driver-google.md": 4000, "customer-apple.md": 4000, "customer-google.md": 4000 };
const problems = [];

// The two sets' names, read from the one file that writes them (no TypeScript loader needed: plain literals).
const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../packages/shared-types/src/review-access.ts"), "utf8");
const namesOf = (set) => {
  const block = new RegExp(`\\n  ${set}: \\{([\\s\\S]*?)\\n  \\},`).exec(source)?.[1] ?? "";
  const shop = /shop: \{ code: "[^"]+", name: "([^"]+)"/.exec(block)?.[1];
  const people = [...source.matchAll(new RegExp(`set: "${set}", audience: "\\w+", address: "[^"]+", givenName: "(\\w+)", familyName: "(\\w+)"`, "g"))].map((m) => `${m[1]} ${m[2]}`);
  return { shop, people };
};
const SETS = { apple: namesOf("apple"), google: namesOf("google") };
for (const [set, n] of Object.entries(SETS)) {
  if (!n.shop || n.people.length !== 3) problems.push(`review-access.ts: could not read the ${set} set's shop and three people`);
}

for (const [name, limit] of Object.entries(FILES)) {
  const path = resolve(dir, name);
  if (!existsSync(path)) {
    problems.push(`${name}: missing`);
    continue;
  }
  const text = readFileSync(path, "utf8");
  const m = /<!-- paste:start -->\n([\s\S]*?)<!-- paste:end -->/.exec(text);
  if (!m) {
    problems.push(`${name}: no <!-- paste:start --> … <!-- paste:end --> part`);
    continue;
  }
  const paste = m[1];
  const bytes = Buffer.byteLength(paste.trim(), "utf8");
  if (bytes > limit) problems.push(`${name}: ${bytes} bytes, over the store's ${limit}`);
  const emails = paste.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
  if (emails.length > 0) problems.push(`${name}: an email address in the text (${emails.join(", ")}) - accounts go in the sign-in fields`);
  if (/(?<!\d)\d{6}(?!\d)/.test(text)) problems.push(`${name}: a six-digit number - never a code or password in the repository`);
  // 129 A: a review phone setup code (nine characters of the registration alphabet, with a digit) is pasted in, never kept.
  if (/\b(?=[A-Z]*[2-9])[2-9A-HJ-NP-Z]{9}\b/.test(text)) problems.push(`${name}: something like a phone setup code - paste it at the store, never into the repository`);
  // Amendment B: its own set only.
  const set = name.includes("apple") ? "apple" : "google";
  const other = SETS[set === "apple" ? "google" : "apple"];
  for (const word of [other.shop, ...other.people].filter(Boolean)) {
    if (text.includes(word)) problems.push(`${name}: names "${word}", which belongs to the other review set`);
  }
  if (name.startsWith("driver-") && SETS[set].shop && !paste.includes(SETS[set].shop)) problems.push(`${name}: does not name its own set's shop "${SETS[set].shop}"`);
  if (/review phone \d|Demo Pantry|demo address/i.test(paste)) problems.push(`${name}: an old (first version) name in the text`);
}

if (problems.length > 0) {
  console.error(`check-review-texts: ${problems.length} problem(s)\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("check-review-texts: the four store texts are within their limits and carry no account details");
