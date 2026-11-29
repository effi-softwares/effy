import { describe, expect, it } from "vitest";

import { answerChanges, answerNeedsEmailWords, PREFERENCE_ANSWERS, preferenceAnswer } from "./notification-preferences";

const orders = { category: "orders", marketing: false, push: true, email: false };
const offers = { category: "offers", marketing: true, push: true, email: false };

describe("one answer per kind (123 R7)", () => {
  it("says what is on now; offers and news are off without a yes", () => {
    expect(preferenceAnswer(orders, false)).toBe("push");
    expect(preferenceAnswer({ ...orders, email: true }, false)).toBe("both");
    expect(preferenceAnswer({ ...orders, push: false, email: true }, false)).toBe("email");
    expect(preferenceAnswer({ ...orders, push: false }, false)).toBe("off");
    expect(preferenceAnswer(offers, false)).toBe("off");
    expect(preferenceAnswer(offers, true)).toBe("push");
  });

  it("order updates: only the channels that differ, never consent", () => {
    expect(answerChanges(orders, false, "both")).toEqual({ changes: [{ category: "orders", channel: "email", enabled: true }], consent: null });
    expect(answerChanges(orders, false, "off")).toEqual({ changes: [{ category: "orders", channel: "push", enabled: false }], consent: null });
  });

  it("offers: an answer is the yes, off is the no, and changing the way keeps the yes", () => {
    expect(answerChanges(offers, false, "push")).toEqual({ changes: [], consent: true });
    expect(answerChanges(offers, true, "off")).toEqual({ changes: [], consent: false });
    expect(answerChanges(offers, true, "both")).toEqual({ changes: [{ category: "offers", channel: "email", enabled: true }], consent: null });
    expect(answerChanges(offers, false, "email")).toEqual({
      changes: [
        { category: "offers", channel: "push", enabled: false },
        { category: "offers", channel: "email", enabled: true },
      ],
      consent: true,
    });
  });

  it("a yes after an old email choice says email again, or turns it off", () => {
    const before = { ...offers, email: true };
    expect(answerChanges(before, false, "both").changes).toEqual([{ category: "offers", channel: "email", enabled: true }]);
    expect(answerChanges(before, false, "push").changes).toEqual([{ category: "offers", channel: "email", enabled: false }]);
    expect(answerNeedsEmailWords(before, false, "both")).toBe(true);
  });

  it("applying an answer gives that answer, from every state", () => {
    for (const marketing of [false, true]) for (const granted of marketing ? [false, true] : [false]) for (const push of [true, false]) for (const email of [true, false]) for (const answer of PREFERENCE_ANSWERS) {
      const choice = { category: "offers", marketing, push, email };
      const { changes, consent } = answerChanges(choice, granted, answer);
      const after = { ...choice };
      for (const c of changes) after[c.channel] = c.enabled;
      expect(preferenceAnswer(after, consent ?? granted)).toBe(answer);
    }
  });

  it("only marketing email that is not on yet needs the email words", () => {
    expect(answerNeedsEmailWords(orders, false, "both")).toBe(false);
    expect(answerNeedsEmailWords(offers, false, "push")).toBe(false);
    expect(answerNeedsEmailWords(offers, true, "email")).toBe(true);
    expect(answerNeedsEmailWords({ ...offers, email: true }, true, "email")).toBe(false);
  });
});
