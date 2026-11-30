/**
 * A driver's PIN sign-in on a registered Effy phone (124; specs/124-shared-driver-phones/contracts/auth-ticket.md). The
 * driver service has already checked the phone, the PIN and the limits and left a one-time ticket; here it stands in for
 * the emailed code. Driver pool only: every other pool's sign-in is untouched.
 */
import { decodeOffered, ticketDigest, type OfferedTicket } from "@effy/edge-shared/phone-ticket";

import { digestsMatch } from "./codec.js";
import { CUSTOM_CHALLENGE, type ChallengeResult } from "./types.js";

/** Between the offer and the answer the app makes one round trip; a slow network gets this much more. */
export const TICKET_ANSWER_SECONDS = 60;

/** The ticket this session was opened with, or null when it was opened with an emailed code. */
export function ticketFromSession(session: readonly ChallengeResult[]): OfferedTicket | null {
  const last = session[session.length - 1];
  if (!last || last.challengeName !== CUSTOM_CHALLENGE) return null;
  return decodeOffered(last.challengeMetadata);
}

/** Constant-time, no I/O: the ticket was spent when it was offered. */
export function verifyTicket(answer: string, offered: OfferedTicket, nowSeconds: number): boolean {
  const matches = digestsMatch(ticketDigest(answer), offered.digest);
  return matches && nowSeconds <= offered.expiresAt + TICKET_ANSWER_SECONDS;
}
