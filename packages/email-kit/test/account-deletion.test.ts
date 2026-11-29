import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import type { MailIdentity } from "../src/audience.js";
import { ACCOUNT_ERASED_TEMPLATE, CATALOG } from "../src/catalog.js";
import { render } from "../src/render.js";

/** 122: the four emails of deleting an account (spec US3, boards 16-19). */
const here = dirname(fileURLToPath(import.meta.url));
const loadFixture = (name: string) => JSON.parse(readFileSync(resolve(here, "../src/fixtures", name), "utf8"));

const identity: MailIdentity = {
  sender: "Effy <no-reply@dev.effyshopping.com>",
  replyToPublic: "hello@effyshopping.com",
  replyToInternal: "workspace-admin@effyshopping.com",
  postalAddress: "1 Test St, Sydney NSW",
};
const plain = (s: string) => s.replace(/&rsquo;|’/g, "'").replace(/\s+/g, " ");

describe("account deletion emails", () => {
  it("the code email says it deletes the account, and keeps Cognito's placeholder", () => {
    const out = render("auth-account-deletion-code", {}, "customer", identity);
    expect(out.subject).toBe("Your code to delete your Effy account");
    expect(out.html).toContain("{####}");
    expect(plain(out.html)).toContain("nothing has changed");
    expect(out.html.toLowerCase()).not.toContain("verify your email");
  });

  it("closed: both dates, the way back, in both parts", () => {
    const vars = loadFixture("account-closed.json");
    const out = render("account-closed", vars, "customer", identity);
    for (const part of [out.html, out.text]) {
      expect(part).toContain(vars.closedOn);
      expect(part).toContain(`Until ${vars.eraseOn}`);
      expect(part).toContain(vars.restoreUrl);
      expect(plain(part)).toContain("This can't be undone.");
    }
  });

  it("erased: what was kept, and that it is the last one; no link to anything", () => {
    const out = render(ACCOUNT_ERASED_TEMPLATE, loadFixture("account-erased.json"), "customer", identity);
    for (const part of [out.html, out.text]) {
      expect(plain(part)).toContain("This is the last email");
      expect(plain(part)).toContain("except on tax invoices you asked for");
      expect(plain(part)).toContain("within 6 months");
    }
    expect(Object.keys(CATALOG["account-erased"].vars)).toEqual(["erasedOn"]);
  });

  it("a failed send never fails the closing, restoring or erasing it is about", () => {
    for (const id of ["account-closed", "account-restored", "account-erased"] as const) {
      expect(CATALOG[id].onSendFailure).toBe("swallow");
    }
  });
});
