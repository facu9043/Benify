export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "OWNER_SUSPENDED"
  | "READ_ONLY"
  | "NOT_FOUND"
  | "NO_ACTIVE_BUSINESS"
  | "SLUG_TAKEN"
  | "TOKEN_EXPIRED"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "RATE_LIMITED"
  | "BOOKING_UNAVAILABLE"
  | "SLOT_TAKEN"
  | "ACTION_NOT_ALLOWED"
  | "OUTSIDE_BOOKING_WINDOW"
  | "OUTSIDE_WORKING_HOURS"
  | "TOO_MANY_FUTURE_APPOINTMENTS"
  | "INTERNAL";

export interface ApiErrorBody {
  error: { code: ApiErrorCode; message: string; fields?: Record<string, string> };
}
