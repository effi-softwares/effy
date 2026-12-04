export type Audience = "customer" | "driver" | "shop" | "back-office";

export interface AudienceProfile {
  readonly audience: Audience;
  /** The product the email names: the sender value `productName`. */
  readonly productName: string;
  /** Staff audiences reply to the internal address. */
  readonly internal: boolean;
}

const PROFILES: Record<Audience, AudienceProfile> = {
  customer: { audience: "customer", productName: "Effy", internal: false },
  driver: { audience: "driver", productName: "Effy Driver", internal: true },
  shop: { audience: "shop", productName: "Effy Shop", internal: true },
  "back-office": { audience: "back-office", productName: "Effy Back-Office", internal: true },
};

export function profileFor(audience: Audience): AudienceProfile {
  const profile = PROFILES[audience];
  if (!profile) throw new Error(`emails: unknown audience '${String(audience)}'`);
  return profile;
}

export interface MailIdentity {
  readonly sender: string;
  readonly replyToPublic: string;
  readonly replyToInternal: string;
}

export function replyAddressFor(profile: AudienceProfile, identity: MailIdentity): string {
  return profile.internal ? identity.replyToInternal : identity.replyToPublic;
}
