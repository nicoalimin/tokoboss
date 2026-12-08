import type { OrderState } from './order-state';

/** D1: actionable source data older than this reads "Data mungkin usang". */
export const SOURCE_STALE_AFTER_MS = 60 * 60 * 1000;

/** Pre-ship states with operator work; terminal/shipped data never stales. */
export const ACTIONABLE_ORDER_STATES: readonly OrderState[] = [
  'ready',
  'processing',
  'ready_to_handover',
];

/** Freshest of source_event_at and last_source_refresh_at (RFC 08 row 10). */
export function sourceDataAsOf(event: Date | null, refresh: Date | null) {
  if (event === null || refresh === null) return event ?? refresh;
  return event > refresh ? event : refresh;
}

/** Manual orders have no provider source; unknown provider age is stale. */
export function isSourceStale(
  state: OrderState,
  manual: boolean,
  asOf: Date | null,
  now: Date
): boolean {
  if (manual || !ACTIONABLE_ORDER_STATES.includes(state)) return false;
  if (asOf === null) return true;
  return now.getTime() - asOf.getTime() > SOURCE_STALE_AFTER_MS;
}

/** HH:mm in Asia/Jakarta (WIB, fixed UTC+7, no DST); copy is row 143b. */
export function wibClock(at: Date): string {
  const wib = new Date(at.getTime() + 7 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(wib.getUTCHours())}:${pad(wib.getUTCMinutes())}`;
}

/** Deadline display keys; never an invented countdown (US07 §2, D1). */
export type DeadlineDisplay =
  | { kind: 'no_sla' }
  | { kind: 'unavailable' }
  | { kind: 'overdue'; minutes: number }
  | { kind: 'remaining'; hours: number; minutes: number };

/** Manual without deadline → Tanpa SLA; provider → Tenggat belum tersedia. */
export function deadlineDisplay(
  manual: boolean,
  deadline: Date | null,
  now: Date
): DeadlineDisplay {
  if (deadline === null) return { kind: manual ? 'no_sla' : 'unavailable' };
  const ms = deadline.getTime() - now.getTime();
  if (ms < 0) return { kind: 'overdue', minutes: Math.floor(-ms / 60000) };
  const left = Math.floor(ms / 60000);
  return {
    kind: 'remaining',
    hours: Math.floor(left / 60),
    minutes: left % 60,
  };
}
