import type { MailIdentity } from "./audience.js";

export class MailConfigError extends Error {}

/** Every environment variable the send path reads; each service's config test holds its serverless.yml to this list. */
export const MAIL_ENV_KEYS = ["MAIL_SENDER", "MAIL_REPLY_TO", "MAIL_REPLY_TO_INTERNAL", "MAIL_CONFIGURATION_SET"] as const;

/**
 * The sending identity. The reply address is shown in every email's footer ("write to …"), so it is required: an email
 * that names no one to write to is not sent. Staff audiences fall back to it when MAIL_REPLY_TO_INTERNAL is empty.
 */
export function identityFromEnv(env: NodeJS.ProcessEnv = process.env): MailIdentity {
  const sender = env.MAIL_SENDER?.trim();
  if (!sender) throw new MailConfigError("MAIL_SENDER is not configured");
  const replyToPublic = env.MAIL_REPLY_TO?.trim();
  if (!replyToPublic) throw new MailConfigError("MAIL_REPLY_TO is not configured");
  return { sender, replyToPublic, replyToInternal: env.MAIL_REPLY_TO_INTERNAL?.trim() || replyToPublic };
}
