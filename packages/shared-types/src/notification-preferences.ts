// A person's notification choices and marketing consent (111): what the preference routes send and take.
// Contracts: specs/111-notification-preferences/contracts/preferences-api.md. Words are not on the wire: clients read
// labels and reasons from notification-categories.ts and the consent wording from @effy/legal-content.

import type { PreferenceChannel } from "./notification-categories";

export type ConsentSurface = "app" | "web";
export type ConsentVia = "settings" | "prompt" | "inbox";
/** 115: consent history rows may also come from an email (the unsubscribe link, a mail program's one-click). */
export type ConsentHistorySurface = ConsentSurface | "email";
export type ConsentHistoryVia = ConsentVia | "email_link" | "one_click";
export type ConsentChannel = "notifications" | "email";

/** One category as the customer sees it: the effective choice per channel (theirs, else the default). */
export interface PreferenceCategoryDTO {
  category: string;
  required: boolean;
  marketing: boolean;
  /** For a marketing category, the push choice; it takes effect only while consent is granted. */
  push: boolean;
  email: boolean;
  /** The channels the customer may change; empty when required. */
  changeable: PreferenceChannel[];
}

export interface ConsentStateDTO {
  granted: boolean;
  /** ISO 8601; null when they have never answered. */
  answeredAt: string | null;
}

export interface MarketingConsentDTO {
  offers: ConsentStateDTO;
  news: ConsentStateDTO;
}

/** `GET` / `PATCH /customer/v1/notification-preferences`. */
export interface NotificationPreferencesDTO {
  categories: PreferenceCategoryDTO[];
  consent: MarketingConsentDTO;
  /** Show the one-time offers ask: they have never answered and have at least one paid order. */
  askForOffers: boolean;
  /** The consent wording version the server holds as current. */
  wordingVersion: string;
  /** 115: the marketing-EMAIL wording version current now; sent back as `emailWordingVersion` when turning email on. */
  emailWordingVersion: string;
}

export interface PreferenceChoiceChange {
  category: string;
  channel: PreferenceChannel;
  enabled: boolean;
}

export interface ConsentChange {
  offers?: boolean;
  news?: boolean;
}

/** `PATCH /customer/v1/notification-preferences`: all or nothing. */
export interface NotificationPreferencesChange {
  surface: ConsentSurface;
  /** Where a consent answer was given; required with `consent`. */
  via?: ConsentVia;
  changes?: PreferenceChoiceChange[];
  consent?: ConsentChange;
  /** The wording version shown; required with `consent`, and must be the current one (else 409). */
  wordingVersion?: string;
  /**
   * 115: the marketing-email wording shown; required when a change turns email ON for offers or news, and must be the
   * current one (else 409 `consent_wording_changed`). Email for a category also needs that category's yes (else 400
   * `consent_required`).
   */
  emailWordingVersion?: string;
}

/** `GET /orders/v1/customers/{customerId}/notification-preferences` (back-office, read-only). */
export interface StaffNotificationPreferencesDTO {
  categories: PreferenceCategoryDTO[];
  consent: MarketingConsentDTO;
  /**
   * 115 FR-008: whether message email can reach them - `suppressed` when their address bounces or reported spam (038's
   * record; repaired in back-office › Deliverability), `no_address` when they have none.
   */
  messageEmail: "reachable" | "no_address" | "suppressed";
}

/** `GET` / `PUT /orders/v1/notifications/settings`. */
export interface NotificationSettingsDTO {
  promoPushPerDay: number;
  promoPushPerWeek: number;
  /** The most people one back-office message may reach (112). Only administrators change it. */
  maxRecipientsPerMessage: number;
  updatedAt: string;
  updatedBy: string;
}

export interface NotificationSettingsUpdate {
  promoPushPerDay: number;
  promoPushPerWeek: number;
  maxRecipientsPerMessage: number;
}

// ---------------------------------------------------------------------------------------------------------------------
// 123: the one answer a customer gives per kind - settings shows it in words and offers these four, never switches.
// Kotlin twin: the customer app's `PreferenceAnswer`.

export type PreferenceAnswer = "both" | "push" | "email" | "off";

export const PREFERENCE_ANSWERS: readonly PreferenceAnswer[] = ["both", "push", "email", "off"];

export const PREFERENCE_ANSWER_WORDS: Record<PreferenceAnswer, string> = {
  both: "Phone and email",
  push: "Phone",
  email: "Email",
  off: "Off",
};

/** The answer a kind has now. Offers and news are off without their yes, whatever the channels hold. */
export function preferenceAnswer(choice: Pick<PreferenceCategoryDTO, "marketing" | "push" | "email">, granted: boolean): PreferenceAnswer {
  if (choice.marketing && !granted) return "off";
  if (choice.push && choice.email) return "both";
  if (choice.push) return "push";
  return choice.email ? "email" : "off";
}

/** Whether an answer needs Effy's marketing-email words first (115): email for offers or news that is not on already. */
export function answerNeedsEmailWords(choice: Pick<PreferenceCategoryDTO, "marketing" | "push" | "email">, granted: boolean, answer: PreferenceAnswer): boolean {
  const now = preferenceAnswer(choice, granted);
  return choice.marketing && (answer === "both" || answer === "email") && now !== "both" && now !== "email";
}

/**
 * What an answer changes: the channels that differ, and for offers and news the yes or no itself. Turning one off says
 * no and leaves the channels as they were, so nothing is recorded that they did not choose.
 */
export function answerChanges(
  choice: Pick<PreferenceCategoryDTO, "category" | "marketing" | "push" | "email">,
  granted: boolean,
  answer: PreferenceAnswer,
): { changes: PreferenceChoiceChange[]; consent: boolean | null } {
  if (choice.marketing && answer === "off") return { changes: [], consent: granted ? false : null };
  const push = answer === "both" || answer === "push";
  const email = answer === "both" || answer === "email";
  const changes: PreferenceChoiceChange[] = [];
  if (choice.push !== push) changes.push({ category: choice.category, channel: "push", enabled: push });
  // A yes to marketing email is always said again when the kind itself was off: it is part of this answer.
  if (choice.email !== email || (choice.marketing && !granted && email)) changes.push({ category: choice.category, channel: "email", enabled: email });
  return { changes, consent: choice.marketing && !granted ? true : null };
}
