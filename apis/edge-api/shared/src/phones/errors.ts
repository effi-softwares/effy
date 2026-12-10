/** A phone-signed request refused. `unrecognised` covers every reason but removal, so nothing is revealed. */
export class PhoneRequestError extends Error {
  constructor(readonly kind: "unrecognised" | "removed") {
    super(kind);
    this.name = "PhoneRequestError";
  }
}

export type PhoneRefusal =
  | "code_invalid"
  | "phone_name_taken"
  | "name_invalid"
  | "phone_not_found"
  | "phone_already_removed"
  | "reason_invalid"
  | "stale"
  | "pin_not_locked"
  | "pin_not_set"
  | "driver_not_found"
  | "current_pin_required"
  | "session_not_found"
  /** 129 A: a real driver on a review phone, or a review driver on a real one. */
  | "driver_unavailable";

/** A phone, code or PIN write refused; the handler maps `reason` to its answer. */
export class PhoneRefusalError extends Error {
  constructor(readonly reason: PhoneRefusal) {
    super(reason);
    this.name = "PhoneRefusalError";
  }
}
