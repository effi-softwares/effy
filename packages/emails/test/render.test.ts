import { describe, expect, it } from "vitest";

import { render } from "../src/render.js";

const identity = { sender: "Effy <no-reply@dev.effyshopping.com>", replyToPublic: "hello@effyshopping.com", replyToInternal: "workspace-admin@effyshopping.com" };

describe("render", () => {
  it("fills the HTML and the text part, with the footer's sender values", () => {
    const r = render("account-restored", { restoredOn: "6 December 2026" }, "customer", identity);
    expect(r.subject).toBe("Your Effy account is back");
    for (const part of [r.html, r.text]) {
      expect(part).toContain("6 December 2026");
      expect(part).toContain("hello@effyshopping.com");
      expect(part).toContain("Effy shopping, ABC street, VIC");
    }
  });

  it("addresses each audience by its own product name and reply address", () => {
    const r = render("auth-sign-in-code", { code: "111111", expiryMinutes: 5, isInternal: true }, "back-office", identity);
    expect(r.subject).toBe("111111 is your Effy Back-Office sign-in code");
    expect(r.text).toContain("workspace-admin@effyshopping.com");
    expect(r.text).toContain("work account");
  });

  it("refuses a message that is not addressed to that audience", () => {
    expect(() => render("order-running-late", { orderNumber: "E-1", windowLine: "Today", orderUrl: "https://x.test/o" }, "driver", identity)).toThrow(/not addressed/);
  });

  it("refuses data that does not match the schema, naming the field", () => {
    expect(() => render("order-running-late", { orderNumber: "E-1", windowLine: "Today", orderUrl: "http://plain" } as never, "customer", identity)).toThrow(/orderUrl/);
  });

  it("escapes markup in a value in the HTML part", () => {
    const r = render("feedback-received", { referenceCode: "FB-1", category: '<img src=x onerror="alert(1)">' }, "customer", identity);
    expect(r.html).not.toContain("<img src=x");
    expect(r.html).toContain("&lt;img");
  });

  it("⚠ leaves Cognito's {####} placeholder exactly as Cognito needs it", () => {
    for (const id of ["auth-sign-up-code", "auth-password-reset-code", "auth-email-verification-code", "auth-step-up-code", "auth-account-deletion-code"] as const) {
      const r = render(id, { code: "{####}" }, "customer", identity);
      expect(r.html).toContain("{####}");
      // First in the subject too: phones offer the code from the notification (operator, 2026-12-04).
      expect(r.subject.startsWith("{####} is your Effy ")).toBe(true);
    }
  });

  it("password: one wording for a first password, another for a change", () => {
    expect(render("account-password-changed", { change: "added" }, "customer", identity).subject).toBe("A password was added to your Effy account");
    expect(render("account-password-changed", { change: "changed" }, "customer", identity).subject).toBe("Your Effy password was changed");
  });
});
