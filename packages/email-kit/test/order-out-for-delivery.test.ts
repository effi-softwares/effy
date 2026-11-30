import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import type { MailIdentity } from "../src/audience.js";
import { CATALOG, validateVars } from "../src/catalog.js";
import { render } from "../src/render.js";

/** Pilot fix 14: "Out for delivery" by email, so a website-only customer hears between the receipt and "delivered". */

const here = dirname(fileURLToPath(import.meta.url));
const vars = JSON.parse(readFileSync(resolve(here, "../src/fixtures/order-out-for-delivery.json"), "utf8"));

const identity: MailIdentity = {
  sender: "Effy <no-reply@dev.effyshopping.com>",
  replyToPublic: "hello@effyshopping.com",
  replyToInternal: "workspace-admin@effyshopping.com",
  postalAddress: "1 Test St, Sydney NSW",
};

const decodeEntities = (s: string) => s.replace(/&#x3D;/g, "=").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

describe("order-out-for-delivery - what it says", () => {
  it("names the order and when it arrives, in the subject and both parts", () => {
    const out = render("order-out-for-delivery", vars, "customer", identity);
    expect(out.subject).toBe(`Your Effy order ${vars.orderNumber} is out for delivery`);
    for (const part of [out.html, out.text]) {
      expect(part).toContain(vars.orderNumber);
      expect(part).toContain(vars.arrival);
    }
  });

  it("links to the order on both parts, unescaped in the text", () => {
    const out = render("order-out-for-delivery", vars, "customer", identity);
    expect(decodeEntities(out.html)).toContain(vars.orderUrl);
    expect(out.text).toContain(vars.orderUrl);
    expect(out.text).not.toContain("&amp;");
  });

  it("asks the customer to keep their phone nearby, and gives a way to reach Effy", () => {
    const out = render("order-out-for-delivery", vars, "customer", identity);
    expect(out.text).toContain("Keep your phone nearby");
    expect(out.text).toContain(identity.replyToPublic);
  });
});

describe("order-out-for-delivery - what it must NEVER say", () => {
  it("has no var that could carry a shop, a count, a driver or a reference", () => {
    const declared = Object.keys(CATALOG["order-out-for-delivery"].vars).sort();
    expect(declared).toEqual(["arrival", "orderNumber", "orderUrl"]);
  });

  it("renders no shop, parcel or package, and no amount", () => {
    const out = render("order-out-for-delivery", vars, "customer", identity);
    const body = `${out.html} ${out.text}`.toLowerCase();
    for (const forbidden of ["parcel", "package", "shop ", "consignment", "tracking"]) expect(body).not.toContain(forbidden);
    expect(out.text).not.toMatch(/\$\s?\d/);
    expect(out.html.toLowerCase()).not.toContain("unsubscribe");
  });

  it("swallows a send failure (the van left either way) and refuses a missing var", () => {
    expect(CATALOG["order-out-for-delivery"].onSendFailure).toBe("swallow");
    const { arrival: _dropped, ...incomplete } = vars;
    expect(validateVars("order-out-for-delivery", incomplete).length).toBeGreaterThan(0);
  });
});
