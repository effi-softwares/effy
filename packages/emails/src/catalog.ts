// What the platform may do with each email: who it is for, who sends it, and what a failed send means. The words, data
// and design are the template's own (templates/<id>/); this is only the sending policy, one entry per template.
import type { Emails, TemplateId } from "../templates/_generated/index.js";
import type { Audience } from "./audience.js";

export type { TemplateId };

/** `order-confirmation` → `orderConfirmation`, the key of the generated `emails` object. */
type Camel<S extends string> = S extends `${infer H}-${infer T}` ? `${H}${Capitalize<Camel<T>>}` : S;

/** The data a template takes, from its schema. */
export type DataFor<T extends TemplateId> = Parameters<Emails[Camel<T>]["render"]>[0];

export interface SendPolicy {
  readonly audiences: readonly Audience[];
  /** "cognito": rendered by the auth CustomMessage trigger and sent by Cognito, never through `sendEmail`. */
  readonly sentBy: "platform" | "cognito";
  /** "throw": the caller must refuse (a code, a confirmation link); "swallow": the rest carries on. */
  readonly onSendFailure: "throw" | "swallow";
}

const ALL: readonly Audience[] = ["customer", "driver", "shop", "back-office"];
const CUSTOMER: readonly Audience[] = ["customer"];
const customer = (onSendFailure: SendPolicy["onSendFailure"] = "swallow"): SendPolicy => ({ audiences: CUSTOMER, sentBy: "platform", onSendFailure });
const cognito = (audiences: readonly Audience[]): SendPolicy => ({ audiences, sentBy: "cognito", onSendFailure: "throw" });

export const CATALOG: Readonly<Record<TemplateId, SendPolicy>> = {
  "auth-sign-in-code": { audiences: ALL, sentBy: "platform", onSendFailure: "throw" },
  "auth-sign-up-code": cognito(CUSTOMER),
  "auth-password-reset-code": cognito(CUSTOMER),
  "auth-email-verification-code": cognito(ALL),
  "auth-step-up-code": cognito(ALL),
  "auth-account-deletion-code": cognito(CUSTOMER),

  "account-closed": customer(),
  "account-restored": customer(),
  "account-erased": customer(),
  "account-password-changed": customer(),

  "order-confirmation": customer(),
  "order-delivered": customer(),
  "order-refunded": customer(),
  "order-cancelled": customer(),
  "order-not-supplied": customer(),
  "order-sent-by-courier": customer(),
  "order-delivery-failed": customer(),
  "order-not-delivered": customer(),
  "order-running-late": customer(),
  "order-out-for-delivery": customer(),
  "order-delivery-changed": customer(),

  "points-credited": customer(),
  "points-expiring": customer(),

  message: customer(),
  "message-offer": customer(),
  "newsletter-confirmation": customer("throw"),
  "feedback-received": customer(),
  "feedback-reply": customer("throw"),

  "staff-invitation": { audiences: ["back-office"], sentBy: "platform", onSendFailure: "throw" },
  "staff-admin-granted": { audiences: ["back-office"], sentBy: "platform", onSendFailure: "swallow" },
  // 130: to the operational mailbox only.
  "staff-dispute": { audiences: ["back-office"], sentBy: "platform", onSendFailure: "swallow" },
  // 131: to the operational mailbox only.
  "staff-driver-data-hold": { audiences: ["back-office"], sentBy: "platform", onSendFailure: "swallow" },
  "driver-pin": { audiences: ["driver"], sentBy: "platform", onSendFailure: "swallow" },
  "driver-welcome": { audiences: ["driver"], sentBy: "platform", onSendFailure: "swallow" },
  "shop-welcome": { audiences: ["shop"], sentBy: "platform", onSendFailure: "swallow" },
};

/** 122: the one template whose delivery events are never recorded (it goes to an address Effy no longer holds). */
export const ACCOUNT_ERASED_TEMPLATE: TemplateId = "account-erased";

export function camelOf(id: TemplateId): Camel<TemplateId> {
  return id.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase()) as Camel<TemplateId>;
}
