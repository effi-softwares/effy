export type DeliveryErrorCode =
  | "invalid_settings"
  | "unknown_postcode"
  | "closed_date_exists"
  | "closed_date_past"
  | "settings_missing"
  // 135: run times - empty, more than 8, malformed or repeated (422); one at or before the cut-off (409, naming it).
  | "run_times_invalid"
  | "run_time_before_cutoff"
  // 135: a postcode with no known place can't go on the list (routes need its point).
  | "postcode_location_unknown"
  // 135: a routing value out of its range (422, every field named).
  | "invalid_routing";

// `code` becomes the problem type, so the console can tell refusals apart; `detail` rides beside it.
export class DeliveryError extends Error {
  constructor(
    public readonly code: DeliveryErrorCode,
    message: string,
    public readonly detail?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "DeliveryError";
  }
}
