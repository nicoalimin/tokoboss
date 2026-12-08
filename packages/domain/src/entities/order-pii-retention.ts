import { isTerminalOrderState, type OrderState } from './order-state';

const DAY_MS = 24 * 60 * 60 * 1000;

/** D5: buyer PII kept 30 days after terminal time or a draft's last edit. */
export const ORDER_PII_RETENTION_MS = 30 * DAY_MS;

/** D5 hard cap: no order keeps buyer PII past creation + 90 days. */
export const ORDER_PII_HARD_CAP_MS = 90 * DAY_MS;

/** D5: max rows per best-effort purge on intake / queue load (rows 52, 122). */
export const ORDER_PII_PURGE_BATCH = 200;

export interface PiiRetentionInput {
  state: OrderState;
  createdAt: Date;
  /** Last edit of a manual draft; read only while `state` is draft. */
  lastEditedAt: Date | null;
  /** COMPLETED / CANCELLED time, or the RETURN_RTS case closure (else null). */
  terminalAt: Date | null;
}

/**
 * `pii_expires_at` (RFC 08 §2.7). Recomputed on every transition or edit and
 * never beyond the 90-day cap. Store disconnect neither deletes nor extends.
 */
export function computePiiExpiresAt(input: PiiRetentionInput): Date {
  const cap = input.createdAt.getTime() + ORDER_PII_HARD_CAP_MS;
  let anchor: Date | null = null;
  if (input.state === 'draft') {
    anchor = input.lastEditedAt ?? input.createdAt;
  } else if (isTerminalOrderState(input.state)) {
    anchor = input.terminalAt;
  }
  if (anchor === null) return new Date(cap);
  return new Date(Math.min(anchor.getTime() + ORDER_PII_RETENTION_MS, cap));
}

/** Purge-on-access guarantee (row 51): expired PII is never readable. */
export function isPiiReadable(expiresAt: Date | null, now: Date): boolean {
  return expiresAt !== null && now.getTime() < expiresAt.getTime();
}
