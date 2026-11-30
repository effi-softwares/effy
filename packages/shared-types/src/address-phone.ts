/**
 * The phone on a delivery address: required, because the driver calls it when they can't find the door
 * or get in. One rule and one set of words for every surface - the address service and checkout enforce
 * it, customer-web and the customer app say it. The app's twin is `AddressPhone.kt`, pinned to
 * `address-phone.fixtures.json` (as is this file, by `address-phone.test.ts`).
 *
 * The number is stored as the customer typed it (trimmed). The driver app dials digits and "+" only.
 */

/** Sent by checkout when the delivery address has no phone a driver can call (422). */
export const PHONE_REQUIRED_CODE = "phone_required";

export const ADDRESS_PHONE_WORDS = {
  /** The form field's label. */
  label: "Phone",
  /** Under the field. */
  hint: "Your driver calls this number if they can't find you.",
  /** The field is empty. */
  missing: "Enter a phone number so your driver can reach you.",
  /** The field holds something that is not a phone number. */
  invalid: "Enter a phone number, like 0412 345 678.",
  /** Checkout, on a saved address with no phone. */
  needed: "Add a phone number to this address so your driver can reach you.",
  /** The action beside `needed`. */
  add: "Add phone number",
  /** Beside an address in a list of choices. */
  short: "Phone number needed",
} as const;

export type PhoneProblem = "missing" | "invalid";

/** Spaces, dashes, dots and brackets are how people write numbers; none of them is dialled. */
const SEPARATORS = /[\s\-().]/g;

/**
 * Australian numbers (02, 03, 04, 07, 08 - ten digits, or +61 and nine), or any other country's number
 * written with "+" and its country code (8 to 15 digits).
 */
const AU_NATIONAL = /^0[23478]\d{8}$/;
const AU_INTERNATIONAL = /^\+61[23478]\d{8}$/;
const OTHER_INTERNATIONAL = /^\+(?!61)[1-9]\d{7,14}$/;

/** What is wrong with a phone, or null when it is a number a driver can call. */
export function phoneProblem(raw: string | null | undefined): PhoneProblem | null {
  const text = (raw ?? "").trim();
  if (text === "") return "missing";
  const dialled = text.replace(SEPARATORS, "");
  if (AU_NATIONAL.test(dialled) || AU_INTERNATIONAL.test(dialled) || OTHER_INTERNATIONAL.test(dialled)) return null;
  return "invalid";
}

/** True when a driver can call this number. */
export function hasDeliveryPhone(raw: string | null | undefined): boolean {
  return phoneProblem(raw) === null;
}

/** The sentence for a problem, for a form field. */
export function phoneProblemWords(problem: PhoneProblem): string {
  return problem === "missing" ? ADDRESS_PHONE_WORDS.missing : ADDRESS_PHONE_WORDS.invalid;
}
