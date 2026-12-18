export type DeliveryErrorCode =
  | "invalid_settings"
  | "unknown_postcode"
  | "closed_date_exists"
  | "closed_date_past"
  | "settings_missing";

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
