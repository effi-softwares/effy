import { describe, expect, it } from "vitest";

import {
  DISPUTE_STATUSES, DISPUTE_STATUS_WORDS, disputeReasonWords, disputeTone, ENDED_DISPUTE_STATUSES, isEndedDispute,
  REFUND_BLOCKING_STATUSES, timeLeftWords,
} from "./disputes";

describe("130 dispute words", () => {
  it("names every status in the spec's words", () => {
    expect(DISPUTE_STATUSES.map((s) => DISPUTE_STATUS_WORDS[s])).toEqual([
      "Warning (needs an answer)", "Warning (under review)", "Warning closed",
      "Needs an answer", "Under review", "Won", "Lost", "Prevented",
    ]);
  });

  it("maps every status to one tone of the closed mapping", () => {
    expect(disputeTone("needs_response")).toBe("warning");
    expect(disputeTone("under_review")).toBe("brand");
    expect(disputeTone("won")).toBe("success");
    expect(disputeTone("lost")).toBe("destructive");
    expect(disputeTone("prevented")).toBe("muted");
  });

  it("only formal open disputes block refunds, and none of them has ended", () => {
    expect(REFUND_BLOCKING_STATUSES).toEqual(["needs_response", "under_review"]);
    for (const s of REFUND_BLOCKING_STATUSES) expect(isEndedDispute(s)).toBe(false);
    expect(ENDED_DISPUTE_STATUSES).toEqual(["warning_closed", "won", "lost", "prevented"]);
  });

  it("says an unknown reason as Other", () => {
    expect(disputeReasonWords("fraudulent")).toBe("Says they didn't make this payment");
    expect(disputeReasonWords("something_new")).toBe("Other");
  });

  it("says the time left", () => {
    const now = new Date("2026-12-16T00:00:00Z");
    expect(timeLeftWords("2026-12-18T12:00:00Z", now)).toBe("2 days left");
    expect(timeLeftWords("2026-12-17T01:00:00Z", now)).toBe("1 day left");
    expect(timeLeftWords("2026-12-16T05:00:00Z", now)).toBe("Due today");
    expect(timeLeftWords("2026-12-15T05:00:00Z", now)).toBe("Past due");
    expect(timeLeftWords(null, now)).toBeNull();
  });
});
