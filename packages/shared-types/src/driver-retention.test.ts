import { describe, expect, it } from "vitest";

import { addDays } from "./delivery-day";
import { addYears, DRIVER_PERSONAL_DAYS, DRIVER_RETENTION_SENTENCE, DRIVER_WORK_YEARS } from "./driver-retention";

describe("131 driver retention", () => {
  it("states the operator's periods", () => {
    expect(DRIVER_PERSONAL_DAYS).toBe(90);
    expect(DRIVER_WORK_YEARS).toBe(7);
    expect(DRIVER_RETENTION_SENTENCE).toContain("90 days after you leave");
    expect(DRIVER_RETENTION_SENTENCE).toContain("7 years after you leave");
  });

  it("counts calendar days and years", () => {
    expect(addDays("2027-01-05", 90)).toBe("2027-04-05");
    expect(addYears("2027-01-05", 7)).toBe("2034-01-05");
    expect(addYears("2028-02-29", 7)).toBe("2035-03-01");
  });
});
