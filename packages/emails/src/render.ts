import { createEmails, type Emails } from "../templates/_generated/index.js";
import { profileFor, replyAddressFor, type Audience, type MailIdentity } from "./audience.js";
import { CATALOG, camelOf, type DataFor, type TemplateId } from "./catalog.js";

export interface RenderedMessage {
  readonly templateId: TemplateId;
  readonly subject: string;
  readonly preheader: string;
  readonly html: string;
  readonly text: string;
}

/** One set of templates per audience and reply address: `createEmails` is meant to be called once and reused. */
const sets = new Map<string, Emails>();

function emailsFor(audience: Audience, identity: MailIdentity): Emails {
  const profile = profileFor(audience);
  const supportEmail = replyAddressFor(profile, identity);
  const key = `${audience}\u0000${supportEmail}`;
  let set = sets.get(key);
  if (!set) {
    set = createEmails({ productName: profile.productName, supportEmail });
    sets.set(key, set);
  }
  return set;
}

/**
 * Renders one email for one audience. Throws when the template is not addressed to the audience, or when the data does
 * not match the template's schema (email-kit's `invalid-data`, naming every field).
 */
export function render<T extends TemplateId>(id: T, data: DataFor<T>, audience: Audience, identity: MailIdentity): RenderedMessage {
  if (!CATALOG[id].audiences.includes(audience)) {
    throw new Error(`emails: '${id}' is not addressed to the '${audience}' audience`);
  }
  const template = emailsFor(audience, identity)[camelOf(id)] as unknown as {
    render(data: unknown): { subject: string; preheader: string; html: string; text: string };
  };
  const email = template.render(data);
  return { templateId: id, subject: email.subject, preheader: email.preheader, html: email.html, text: email.text };
}
