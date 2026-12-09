/**
 * US07 order error codes + HTTP mapping (RFC 08 row 29).
 * Messages are client-safe: no PII and nothing about another workspace.
 */

export type OrderErrorCode =
  | 'ORDER_NOT_FOUND'
  | 'ORDER_VERSION_CONFLICT'
  | 'ORDER_TRANSITION_INVALID'
  | 'ORDER_CHECKS_INCOMPLETE'
  | 'ORDER_STOCK_SHORTAGE'
  | 'ORDER_SOURCE_UNAVAILABLE'
  | 'ORDER_VALIDATION'
  | 'ROLE_FORBIDDEN';

export const ORDER_ERROR_HTTP_STATUS: Record<OrderErrorCode, number> = {
  ORDER_NOT_FOUND: 404,
  ORDER_VERSION_CONFLICT: 409,
  ORDER_TRANSITION_INVALID: 409,
  ORDER_CHECKS_INCOMPLETE: 409,
  ORDER_STOCK_SHORTAGE: 409,
  ORDER_SOURCE_UNAVAILABLE: 502,
  ORDER_VALIDATION: 400,
  ROLE_FORBIDDEN: 403,
};

export type OrderError = Error & { code: OrderErrorCode };

/** Build a coded order error; callers pass a client-safe message. */
export function orderError(code: OrderErrorCode, message: string): OrderError {
  const err = new Error(message) as OrderError;
  err.code = code;
  return err;
}

/** Unknown / out-of-scope order → 404 (no enumeration). */
export const orderNotFound = () =>
  orderError(
    'ORDER_NOT_FOUND',
    'Order tidak tersedia dalam cakupan akses Anda.'
  );

/** Stale expectedVersion → 409 (reload). */
export const orderVersionConflict = () =>
  orderError(
    'ORDER_VERSION_CONFLICT',
    'Data sudah berubah. Muat ulang basket.'
  );

/** HTTP status for an order error code; anything else → 500. */
export function orderErrorStatus(err: unknown): number {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && code in ORDER_ERROR_HTTP_STATUS
    ? ORDER_ERROR_HTTP_STATUS[code as OrderErrorCode]
    : 500;
}
