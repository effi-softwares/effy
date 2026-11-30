import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import type { MailIdentity } from "../src/audience.js";
import { CATALOG, validateVars } from "../src/catalog.js";
import { render } from "../src/render.js";

/** Pilot fixes 19-22: refund, cancellation, unavailable items, a failed delivery and a late one - by email. */

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => JSON.parse(readFileSync(resolve(here, `../src/fixtures/${name}.json`), "utf8"));
const identity: MailIdentity = {
  sender: "Effy <no-reply@dev.effyshopping.com>",
  replyToPublic: "hello@effyshopping.com",
  replyToInternal: "workspace-admin@effyshopping.com",
  postalAddress: "1 Test St, Sydney NSW",
};
const decode = (s: string) => s.replace(/&#x3D;/g, "=").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, '"');

const NOTICES = ["order-refunded", "order-cancelled", "order-items-unavailable", "order-delivery-failed", "order-running-late"] as const;

describe.each(NOTICES)("%s", (name) => {
  const vars = fixture(name);
  const out = () => render(name, vars, "customer", identity);

  it("names the order in the subject and both parts, and links to it", () => {
    const o = out();
    expect(o.subject).toContain(vars.orderNumber);
    expect(o.html).toContain(vars.orderNumber);
    expect(o.text).toContain(vars.orderNumber);
    expect(decode(o.html)).toContain(vars.orderUrl);
    expect(o.text).toContain(vars.orderUrl);
  });

  it("never names a shop, a parcel or a package, and carries no unsubscribe", () => {
    const body = `${out().html} ${out().text}`.toLowerCase();
    for (const banned of ["parcel", "package", "shop ", "supplier", "consignment", "unsubscribe"]) expect(body).not.toContain(banned);
  });

  it("gives a way to reach Effy, swallows a send failure and refuses a missing var", () => {
    expect(out().text).toContain(identity.replyToPublic);
    expect(CATALOG[name].onSendFailure).toBe("swallow");
    const { orderUrl: _dropped, ...incomplete } = vars;
    expect(validateVars(name, incomplete).length).toBeGreaterThan(0);
  });
});

describe("what each one says", () => {
  it("a refund says how much, for what and when", () => {
    const v = fixture("order-refunded");
    const t = render("order-refunded", v, "customer", identity).text;
    for (const s of [v.amount, v.forWhat, v.whenLine]) expect(t).toContain(s);
  });

  it("a cancellation says the refund only when there is one", () => {
    const v = fixture("order-cancelled");
    expect(render("order-cancelled", v, "customer", identity).text).toContain(`We've refunded ${v.refundAmount}`);
    expect(render("order-cancelled", { ...v, hasRefund: false }, "customer", identity).text).not.toContain("refunded");
  });

  it("unavailable items are listed one by one, with their quantities", () => {
    const v = fixture("order-items-unavailable");
    const t = render("order-items-unavailable", v, "customer", identity).text;
    for (const i of v.items) expect(t).toContain(`${i.name} (Qty ${i.quantity})`);
  });

  it("a failed delivery says why, and a late one the time it misses", () => {
    expect(render("order-delivery-failed", fixture("order-delivery-failed"), "customer", identity).text).toContain("no one was home");
    expect(render("order-running-late", fixture("order-running-late"), "customer", identity).text).toContain("Today, 4 pm – 6 pm");
  });
});
