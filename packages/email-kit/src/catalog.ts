import type { Audience, AudienceProfile } from "./audience.js";

type ScalarSpec = "string" | "number" | "boolean";

type VarSpec = ScalarSpec | { readonly of: Readonly<Record<string, ScalarSpec>> };

type VarShape = Readonly<Record<string, VarSpec>>;

type FromScalar<S extends ScalarSpec> = S extends "string" ? string : S extends "number" ? number : boolean;

type FromSpec<S extends VarSpec> = S extends ScalarSpec
  ? FromScalar<S>
  : S extends { of: infer R extends Readonly<Record<string, ScalarSpec>> }
    ? readonly { readonly [K in keyof R]: FromScalar<R[K]> }[]
    : never;

type VarsOf<S extends VarShape> = { readonly [K in keyof S]: FromSpec<S[K]> };

export type SentBy = "platform" | "cognito";

export interface MessageEntry<S extends VarShape = VarShape> {
  readonly vars: S;
  readonly subject: (vars: VarsOf<S>, profile: AudienceProfile) => string;
  readonly preheader: (vars: VarsOf<S>, profile: AudienceProfile) => string;
  readonly audiences: readonly Audience[];
  readonly sentBy: SentBy;
  readonly onSendFailure: "throw" | "swallow";
}

const ALL_AUDIENCES: readonly Audience[] = ["customer", "driver", "shop", "back-office"];
const CUSTOMER_ONLY: readonly Audience[] = ["customer"];
const BACK_OFFICE_ONLY: readonly Audience[] = ["back-office"];
const DRIVER_ONLY: readonly Audience[] = ["driver"];

export const TEMPLATE_ID_GRAMMAR = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

export const CATALOG = {
  "auth-sign-in-code": {
    vars: { code: "string", expiryMinutes: "number", isInternal: "boolean" },
    subject: (v, p) => `${v.code} is your ${p.productName} sign-in code`,
    preheader: (v) => `Enter this code to sign in. It expires in ${v.expiryMinutes} minutes.`,
    audiences: ALL_AUDIENCES,
    sentBy: "platform",
    onSendFailure: "throw",
  },

  "auth-sign-up-code": {
    vars: {},
    subject: (_v, p) => `Confirm your email for ${p.productName}`,
    preheader: () => "Enter this code to finish setting up your account.",
    audiences: CUSTOMER_ONLY,
    sentBy: "cognito",
    onSendFailure: "throw",
  },

  "auth-password-reset-code": {
    vars: {},
    subject: (_v, p) => `Reset your ${p.productName} password`,
    preheader: () => "Enter this code to choose a new password.",
    audiences: CUSTOMER_ONLY,
    sentBy: "cognito",
    onSendFailure: "throw",
  },

  "auth-email-verification-code": {
    vars: {},
    subject: (_v, p) => `Verify your email for ${p.productName}`,
    preheader: () => "Enter this code to confirm this email address.",
    audiences: ALL_AUDIENCES,
    sentBy: "cognito",
    onSendFailure: "throw",
  },

  "auth-step-up-code": {
    vars: {},
    subject: (_v, p) => `Your ${p.productName} verification code`,
    preheader: () => "Enter this code to continue.",
    audiences: ALL_AUDIENCES,
    sentBy: "cognito",
    onSendFailure: "throw",
  },

  // 122: the code that deletes an account (Cognito-sent: the CustomMessage trigger picks it by the request's purpose).
  "auth-account-deletion-code": {
    vars: {},
    subject: (_v, p) => `Your code to delete your ${p.productName} account`,
    preheader: () => "Enter this code to delete your account. It can only be used once.",
    audiences: CUSTOMER_ONLY,
    sentBy: "cognito",
    onSendFailure: "throw",
  },

  // 122: the account's own life, told by email. Service messages: no marketing choice applies. Dates are words.
  "account-closed": {
    vars: { closedOn: "string", eraseOn: "string", restoreUrl: "string" },
    subject: (_v, p) => `Your ${p.productName} account is closed`,
    preheader: (v) => `It will be erased on ${v.eraseOn}. You can change your mind until then.`,
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "account-restored": {
    vars: { restoredOn: "string" },
    subject: (_v, p) => `Your ${p.productName} account is back`,
    preheader: () => "Everything is as you left it and nothing will be erased.",
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  // ⚠ Sent once, after erasure, to an address Effy no longer holds. `admin` deliverability ignores every event of this
  // template (ACCOUNT_ERASED_TEMPLATE), or the address would be written back.
  "account-erased": {
    vars: { erasedOn: "string" },
    subject: (_v, p) => `Your ${p.productName} account has been erased`,
    preheader: (v) => `Your personal data was erased on ${v.erasedOn}.`,
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "account-password-changed": {
    vars: { isFirstPassword: "boolean" },
    subject: (v, p) =>
      v.isFirstPassword
        ? `A password was added to your ${p.productName} account`
        : `Your ${p.productName} password was changed`,
    preheader: () => "If this wasn't you, contact support straight away.",
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "order-confirmation": {
    vars: {
      orderNumber: "string",
      placedAt: "string",
      deliveryLabel: "string",
      deliveryEstimate: "string",
      deliveryMethod: "string",
      deliveryPreheader: "string",
      items: {
        of: { name: "string", quantity: "string", unitPrice: "string", lineTotal: "string" },
      },
      subtotal: "string",
      hasDiscount: "boolean",
      discountLabel: "string",
      discountAmount: "string",
      hasDeliveryFee: "boolean",
      deliveryFee: "string",
      hasDeliveryLines: "boolean",
      deliveryLines: {
        of: { label: "string", amount: "string" },
      },
      total: "string",
      hasPaymentMethod: "boolean",
      paymentMethod: "string",
      hasPoints: "boolean",
      pointsPaid: "string",
      deliveryAddress: "string",
      billingSameAsDelivery: "boolean",
      billingAddress: "string",
      orderUrl: "string",
    },
    subject: (v, p) => `Your ${p.productName} order ${v.orderNumber} is confirmed`,
    preheader: (v) => String(v.deliveryPreheader),
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "order-delivered": {
    vars: {
      orderNumber: "string",
      deliveredOn: "string",
      orderUrl: "string",
      // Pilot fix 24: a door photo exists, on the order page.
      hasPhoto: "boolean",
    },
    subject: (v, p) => `Your ${p.productName} order ${v.orderNumber} has arrived`,
    preheader: () => "Everything in your order has been delivered.",
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  // Pilot fixes 19-22: what the customer was not told. Never a shop, a parcel or a driver.
  "order-refunded": {
    vars: {
      orderNumber: "string",
      amount: "string",
      forWhat: "string",
      whenLine: "string",
      orderUrl: "string",
    },
    subject: (v, p) => `Your ${p.productName} order ${v.orderNumber}: refund of ${v.amount}`,
    preheader: (v) => `We've refunded ${v.amount} for ${v.forWhat}.`,
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "order-cancelled": {
    vars: {
      orderNumber: "string",
      hasRefund: "boolean",
      refundAmount: "string",
      whenLine: "string",
      orderUrl: "string",
    },
    subject: (v, p) => `Your ${p.productName} order ${v.orderNumber} was cancelled`,
    preheader: () => "Your order was cancelled.",
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "order-items-unavailable": {
    vars: {
      orderNumber: "string",
      items: {
        of: { name: "string", quantity: "string" },
      },
      orderUrl: "string",
    },
    subject: (v, p) => `Some items in your ${p.productName} order ${v.orderNumber} aren't available`,
    preheader: () => "We couldn't get everything in your order.",
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "order-delivery-failed": {
    vars: {
      orderNumber: "string",
      reasonLine: "string",
      orderUrl: "string",
    },
    subject: (v, p) => `We couldn't deliver your ${p.productName} order ${v.orderNumber}`,
    preheader: () => "We'll be in touch to arrange another time.",
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "order-running-late": {
    vars: {
      orderNumber: "string",
      windowLine: "string",
      orderUrl: "string",
    },
    subject: (v, p) => `Your ${p.productName} order ${v.orderNumber} is running late`,
    preheader: () => "Sorry - it will arrive after its delivery time.",
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  // Pilot fix 14: an Effy order has left the hub on a van. Never a parcel, shop or driver name.
  "order-out-for-delivery": {
    vars: {
      orderNumber: "string",
      arrival: "string",
      orderUrl: "string",
    },
    subject: (v, p) => `Your ${p.productName} order ${v.orderNumber} is out for delivery`,
    preheader: () => "It's on the van and on its way to you.",
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "order-with-courier": {
    vars: {
      orderNumber: "string",
      courierName: "string",
      hasReference: "boolean",
      reference: "string",
      hasTracking: "boolean",
      trackingUrl: "string",
      orderUrl: "string",
    },
    subject: (v, p) => `Your ${p.productName} order ${v.orderNumber} is with the courier`,
    preheader: (v) => `A parcel from your order is on its way with ${v.courierName}.`,
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "order-delivery-changed": {
    vars: {
      orderNumber: "string",
      movedLine: "string",
      arrivalLine: "string",
      hasCompensation: "boolean",
      compensationLine: "string",
      orderUrl: "string",
    },
    subject: (v, p) => `Your ${p.productName} order ${v.orderNumber}: a change to its delivery`,
    preheader: (v) => String(v.movedLine),
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "points-credited": {
    vars: {
      points: "string",
      valueAmount: "string",
      reasonWords: "string",
      expiresOn: "string",
      pointsUrl: "string",
    },
    subject: (v, p) => `You've received ${v.points} ${p.productName} points`,
    preheader: (v) => `They're worth $${v.valueAmount} off your next order.`,
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "points-expiring": {
    vars: {
      points: "string",
      valueAmount: "string",
      expiresOn: "string",
      pointsUrl: "string",
      shopUrl: "string",
    },
    subject: (v, p) => `${v.points} of your ${p.productName} points expire on ${v.expiresOn}`,
    preheader: (v) => `Use them before then - they're worth $${v.valueAmount}.`,
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  // 115: a back-office message by email (offers and news to customers who turned email on; important and direct to
  // every customer). The words are the message's own; marketing kinds carry the unsubscribe link and headers.
  message: {
    vars: {
      title: "string",
      preheader: "string",
      paragraphs: { of: { text: "string" } },
      hasImage: "boolean",
      imageUrl: "string",
      buttonLabel: "string",
      buttonUrl: "string",
      marketing: "boolean",
      reason: "string",
      senderName: "string",
      unsubscribeUrl: "string",
    },
    subject: (v) => String(v.title),
    preheader: (v) => String(v.preheader),
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "newsletter-confirmation": {
    vars: { confirmUrl: "string", expiresIn: "string" },
    subject: (_v, p) => `Confirm your ${p.productName} subscription`,
    preheader: () => "One tap to confirm, and we'll keep you posted.",
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "throw",
  },

  "feedback-received": {
    vars: { referenceCode: "string", category: "string" },
    subject: (_v, p) => `We got your feedback - ${p.productName}`,
    preheader: () => "Thanks for taking the time. Here's your reference.",
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  "feedback-reply": {
    vars: {
      replyBody: "string",
      originalMessage: "string",
      category: "string",
      referenceCode: "string",
    },
    subject: (v, p) => `Re: your ${p.productName} feedback (${v.referenceCode})`,
    preheader: () => "A reply from the Effy team.",
    audiences: CUSTOMER_ONLY,
    sentBy: "platform",
    onSendFailure: "throw",
  },

  // 119: a person added to the back-office team. No code, no password, no link that signs in (FR-012).
  "staff-invitation": {
    vars: { role: "string", backOfficeUrl: "string" },
    subject: (_v, p) => `You have access to ${p.productName}`,
    preheader: () => "Sign in with this email address and a six-digit code.",
    audiences: BACK_OFFICE_ONLY,
    sentBy: "platform",
    onSendFailure: "throw",
  },

  // 119: told to every OTHER active administrator when someone is made one (FR-016).
  "staff-admin-granted": {
    vars: { name: "string", email: "string", actorName: "string", when: "string", backOfficeUrl: "string" },
    subject: (v) => `${v.name} was made an Administrator`,
    preheader: () => "If you did not expect this, open Team and access.",
    audiences: BACK_OFFICE_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },

  // 124: a driver's PIN for Effy phones was set, changed or cleared. Never the PIN, and no link that signs in.
  "driver-pin": {
    vars: { heading: "string", line: "string" },
    subject: (v) => String(v.heading),
    preheader: (v) => String(v.line),
    audiences: DRIVER_ONLY,
    sentBy: "platform",
    onSendFailure: "swallow",
  },
} as const satisfies Record<string, MessageEntry>;

export type TemplateId = keyof typeof CATALOG;

/** 122: the one template whose delivery events are never recorded. */
export const ACCOUNT_ERASED_TEMPLATE: TemplateId = "account-erased";

export type VarsFor<T extends TemplateId> = VarsOf<(typeof CATALOG)[T]["vars"]>;

export function templateIds(): TemplateId[] {
  return Object.keys(CATALOG) as TemplateId[];
}

export function validateVars(id: TemplateId, vars: unknown): string[] {
  if (!isRecord(vars)) {
    return [`${id}: variables must be an object, got ${vars === null ? "null" : typeof vars}`];
  }
  const errors: string[] = [];
  for (const [key, spec] of Object.entries(CATALOG[id].vars as VarShape)) {
    const value = vars[key];
    if (value === undefined) {
      errors.push(`${id}: missing required variable '${key}'`);
    } else if (typeof spec === "string") {
      if (!isScalar(spec, value)) errors.push(`${id}: variable '${key}' must be ${spec}, got ${typeof value}`);
    } else if (!Array.isArray(value)) {
      errors.push(`${id}: variable '${key}' must be an array of objects, got ${typeof value}`);
    } else {
      value.forEach((row, i) => errors.push(...validateRow(id, `${key}[${i}]`, spec.of, row)));
    }
  }
  return errors;
}

function validateRow(id: TemplateId, path: string, fields: Record<string, ScalarSpec>, row: unknown): string[] {
  if (!isRecord(row)) return [`${id}: '${path}' must be an object`];
  return Object.entries(fields).flatMap(([field, spec]) => {
    if (row[field] === undefined) return [`${id}: '${path}' is missing field '${field}' (${spec})`];
    if (!isScalar(spec, row[field])) return [`${id}: '${path}.${field}' must be ${spec}, got ${typeof row[field]}`];
    return [];
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isScalar(spec: ScalarSpec, value: unknown): boolean {
  if (spec === "number") return typeof value === "number" && Number.isFinite(value);
  return typeof value === spec;
}
