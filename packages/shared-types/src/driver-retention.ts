// 131: how long Effy keeps a driver's data after they leave - written once. The fleet service's clean-up reads the numbers,
// back-office reads the words, and the Driver Privacy Notice is tested against them (legal-content `documents.test.ts`).
// Operator decision 2026-12-16: personal extras for 90 days; the work record for 7 years (Fair Work record-keeping).

/** Personal extras are erased this many days after the day a driver left (Effy's clock). */
export const DRIVER_PERSONAL_DAYS = 90;

/** The work record stops naming the driver this many years after they left. */
export const DRIVER_WORK_YEARS = 7;

export const DRIVER_PERSONAL_ITEMS =
  "your mobile number, emergency contact, licence details, notes, avatar, PIN, notifications and app usage data";

export const DRIVER_WORK_ITEMS = "your name, work email, start and leaving dates, hours, and the work you did";

/** What the privacy notice says, in its words. */
export const DRIVER_RETENTION_SENTENCE =
  `Your personal details (${DRIVER_PERSONAL_ITEMS}) are kept for ${DRIVER_PERSONAL_DAYS} days after you leave, then erased. ` +
  `Your work record (${DRIVER_WORK_ITEMS}) is kept for ${DRIVER_WORK_YEARS} years after you leave, as employment law ` +
  "requires; after that your work stays with the orders it belongs to, without your name.";

/** A departed driver's data, as back-office sees it. */
export interface DriverRetention {
  /** yyyy-mm-dd on Effy's clock. */
  leftOn: string;
  /** leftOn + 90 days. */
  personalEraseOn: string;
  personalErasedAt: string | null;
  /** The database part is done; the sign-in account or analytics are still being removed. */
  erasing: boolean;
  /** leftOn + 7 years. */
  anonymiseOn: string;
  anonymisedAt: string | null;
  hold: { reason: string; placedBy: string; placedAt: string } | null;
}

/** "Former driver 12" - what an anonymised driver is called everywhere. */
export const formerDriverName = (n: number): string => `Former driver ${n}`;

/** An erased field, as staff read it. Never blank, never "not set". */
export const ERASED_WORD = "Erased";

/** `leftOn` (yyyy-mm-dd) plus whole days, as yyyy-mm-dd. */
export function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** `leftOn` (yyyy-mm-dd) plus whole years; 29 February becomes 1 March. */
export function addYears(day: string, years: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() + years);
  return d.toISOString().slice(0, 10);
}
