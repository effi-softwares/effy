import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.fn();

vi.mock("@aws-sdk/client-sesv2", () => ({
  SESv2Client: class {
    send = send;
  },
  SendEmailCommand: class {
    constructor(readonly input: unknown) {}
  },
}));

async function loadSend() {
  const mod = await import("../src/send.js");
  mod.resetMailerForTests();
  return mod;
}

function lastInput(): Record<string, any> {
  return (send.mock.calls.at(-1)?.[0] as { input: Record<string, any> }).input;
}

const KEYS = ["MAIL_SENDER", "MAIL_REPLY_TO", "MAIL_REPLY_TO_INTERNAL", "MAIL_CONFIGURATION_SET"];

beforeEach(() => {
  send.mockReset();
  send.mockResolvedValue({ MessageId: "mid-1" });
  process.env.MAIL_SENDER = "Effy <no-reply@dev.effyshopping.com>";
  process.env.MAIL_REPLY_TO = "hello@effyshopping.com";
  process.env.MAIL_CONFIGURATION_SET = "effy-dev-mail";
});

afterEach(() => {
  for (const k of KEYS) delete process.env[k];
  vi.resetModules();
});

const code = { code: "424242", expiryMinutes: 5, isInternal: false };

describe("MAIL_ENV_KEYS", () => {
  it("⚠ names EXACTLY the environment variables the mail path reads - self-check, so it cannot drift", async () => {
    const { MAIL_ENV_KEYS } = await import("../src/config.js");
    const here = dirname(fileURLToPath(import.meta.url));
    const read = new Set<string>();
    for (const file of ["../src/config.ts", "../src/send.ts"]) {
      const src = readFileSync(resolve(here, file), "utf8");
      for (const m of src.matchAll(/\benv\.([A-Z][A-Z0-9_]*)/g)) read.add(m[1]!);
    }
    expect(new Set(MAIL_ENV_KEYS)).toEqual(read);
  });
});

describe("identityFromEnv", () => {
  it("refuses a missing sender or reply address (the footer names the reply address)", async () => {
    const { identityFromEnv, MailConfigError } = await import("../src/config.js");
    expect(() => identityFromEnv({ MAIL_REPLY_TO: "hello@effyshopping.com" })).toThrow(MailConfigError);
    expect(() => identityFromEnv({ MAIL_SENDER: "x@y.z" })).toThrow(MailConfigError);
    expect(identityFromEnv({ MAIL_SENDER: "x@y.z", MAIL_REPLY_TO: "hello@effyshopping.com" }).replyToInternal).toBe("hello@effyshopping.com");
  });
});

describe("sendEmail", () => {
  it("builds a Simple message with both body parts, the tag and the header", async () => {
    const { sendEmail } = await loadSend();
    await sendEmail("auth-sign-in-code", code, { to: "person@example.com", audience: "customer" });

    const i = lastInput();
    expect(i.FromEmailAddress).toBe("Effy <no-reply@dev.effyshopping.com>");
    expect(i.Destination.ToAddresses).toEqual(["person@example.com"]);
    expect(i.EmailTags).toEqual([{ Name: "effy-template", Value: "auth-sign-in-code" }]);
    expect(i.Content.Simple.Headers).toEqual([{ Name: "X-Effy-Template", Value: "auth-sign-in-code" }]);
    expect(i.Content.Simple.Subject.Data).toBe("424242 is your Effy sign-in code");
    expect(i.Content.Simple.Body.Html.Data).toContain("424242");
    expect(i.Content.Simple.Body.Text.Data).toContain("424242");
    expect(i.ConfigurationSetName).toBe("effy-dev-mail");
  });

  it("⚠ puts the sign-in code FIRST in the subject: phones offer it above the keyboard from the notification", async () => {
    const { sendEmail } = await loadSend();
    await sendEmail("auth-sign-in-code", code, { to: "person@example.com", audience: "customer" });
    expect(lastInput().Content.Simple.Subject.Data).toMatch(/^424242 /);
    // …and in no tag or header.
    expect(JSON.stringify({ ...lastInput(), Content: undefined, Destination: undefined })).not.toContain("424242");
  });

  it("derives the reply address and the product name from the audience", async () => {
    const { sendEmail } = await loadSend();
    await sendEmail("auth-sign-in-code", { ...code, isInternal: true }, { to: "op@example.com", audience: "shop" });
    expect(lastInput().ReplyToAddresses).toEqual(["hello@effyshopping.com"]);
    expect(lastInput().Content.Simple.Subject.Data).toBe("424242 is your Effy Shop sign-in code");

    process.env.MAIL_REPLY_TO_INTERNAL = "workspace-admin@effyshopping.com";
    await sendEmail("auth-sign-in-code", { ...code, isInternal: true }, { to: "op@example.com", audience: "shop" });
    expect(lastInput().ReplyToAddresses).toEqual(["workspace-admin@effyshopping.com"]);
    expect(lastInput().Content.Simple.Body.Text.Data).toContain("workspace-admin@effyshopping.com");
  });

  it("sends to the SES simulator for a phantom recipient", async () => {
    const { sendEmail } = await loadSend();
    await sendEmail("auth-sign-in-code", code, { to: "nobody@example.com", audience: "customer", phantom: true });
    expect(lastInput().Destination.ToAddresses).toEqual(["success@simulator.amazonses.com"]);
  });

  it("adds extra headers and a subject prefix (115)", async () => {
    const { sendEmail } = await loadSend();
    await sendEmail(
      "message",
      { title: "Hello", preheader: "Hi", paragraphs: [{ text: "Body" }], buttonLabel: "Open in Effy", buttonUrl: "https://dev.effyshopping.com/" },
      { to: "a@b.c", audience: "customer", subjectPrefix: "Test: ", headers: [{ name: "List-Unsubscribe", value: "<https://x>" }] },
    );
    expect(lastInput().Content.Simple.Subject.Data).toBe("Test: Hello");
    expect(lastInput().Content.Simple.Headers).toContainEqual({ Name: "List-Unsubscribe", Value: "<https://x>" });
  });

  it("refuses a Cognito-sent template", async () => {
    const { sendEmail } = await loadSend();
    await expect(sendEmail("auth-sign-up-code", { code: "{####}" }, { to: "a@b.c", audience: "customer" })).rejects.toThrow(/Cognito/);
    expect(send).not.toHaveBeenCalled();
  });

  describe("failure policy", () => {
    it("⚠ THROWS for a message whose policy is throw (an unsent sign-in code is a lockout)", async () => {
      send.mockRejectedValueOnce(new Error("ses down"));
      const { sendEmail } = await loadSend();
      await expect(sendEmail("auth-sign-in-code", code, { to: "person@example.com", audience: "customer" })).rejects.toThrow();
    });

    it("⚠ SWALLOWS for a message whose policy is swallow (the change already happened)", async () => {
      send.mockRejectedValueOnce(new Error("ses down"));
      const { sendEmail } = await loadSend();
      const result = await sendEmail("account-password-changed", { change: "changed" }, { to: "person@example.com", audience: "customer" });
      expect(result.outcome).toBe("failed");
    });

    it("a missing mail configuration is a failed send, by the same policy", async () => {
      delete process.env.MAIL_SENDER;
      const { sendEmail } = await loadSend();
      const r = await sendEmail("account-password-changed", { change: "changed" }, { to: "p@example.com", audience: "customer" });
      expect(r.outcome).toBe("failed");
      expect(send).not.toHaveBeenCalled();
    });
  });
});
