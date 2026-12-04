// A new driver's welcome email (2026-12-04): their account is ready, open the Effy Driver app and sign in with this
// address. No code, no password, no link that signs in. Never fails the create: a failed send is logged by @effy/emails.
import { logger } from "@effy/edge-shared";
import { sendEmail } from "@effy/emails/send";

/** "Sam Rivers" → "Sam"; a name with no letters says "there" (the email still reads "Welcome, there"). */
export function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0] || "there";
}

export async function sendDriverWelcome(to: string, name: string): Promise<void> {
  await sendEmail("driver-welcome", { firstName: firstNameOf(name) }, { to, audience: "driver" }, logger);
}
