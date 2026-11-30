import { isDomainError } from "@effy/api-client"

export function exceptionMutationError(err: unknown): string {
  if (!isDomainError(err)) {
    return "Something went wrong. Nothing was changed - try again."
  }

  if (err.status === 403) {
    return "You do not have permission to close a delivery exception. Ask an admin or a manager."
  }
  // Pilot fix 32: the decision's work isn't done yet.
  const NOT_YET: Record<string, string> = {
    choose_new_window: "Its delivery time has passed. Choose a new day or time on the order, then come back.",
    attempts_exhausted: "This order has been tried twice already. Send it by courier, or refund it.",
    not_moved_to_courier: "It isn't a courier order yet. Use “Send by courier…” on the order, then come back.",
    refund_first: "There's no refund on the order yet. Refund it from the order page, then come back.",
  }
  if (err.code && NOT_YET[err.code]) return NOT_YET[err.code]!
  if (err.status === 404) {
    return "That exception is no longer there - somebody may have closed it already. Reload to see."
  }

  return "That could not be closed. Nothing was changed."
}
