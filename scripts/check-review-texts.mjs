#!/usr/bin/env node
// 129: the four store review texts (docs/store-submission/review/). Fails when one is missing, when its paste part is
// over the store's limit (Apple's Notes: 4,000 bytes), when it carries any email address (the account goes in the
// store's sign-in fields, never in the text), or any six-digit run (a review code or a password-like number).
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const dir = resolve(dirname(fileURLToPath(import.meta.url)), "../docs/store-submission/review");
const FILES = { "driver-apple.md": 4000, "driver-google.md": 4000, "customer-apple.md": 4000, "customer-google.md": 4000 };
const problems = [];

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
}

if (problems.length > 0) {
  console.error(`check-review-texts: ${problems.length} problem(s)\n  ${problems.join("\n  ")}`);
  process.exit(1);
}
console.log("check-review-texts: the four store texts are within their limits and carry no account details");
