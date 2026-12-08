import {
  computePiiExpiresAt,
  deadlineDisplay,
  isPiiReadable,
  isSourceStale,
  ORDER_PII_PURGE_BATCH,
  sourceDataAsOf,
  wibClock,
} from '@tokoboss/domain';
import { describe, expect, it } from 'vitest';

/**
 * US07 PII retention clocks and source freshness (UTA-43 / RFC 08 row 21,
 * domain rows 10/11). The domain package has no test runner, so they are
 * covered here.
 */
const DAY = 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;
const T0 = new Date('2026-01-01T00:00:00.000Z');
const at = (ms: number) => new Date(T0.getTime() + ms);

describe('PII retention clocks (D5)', () => {
  it('keeps PII 30 days after terminal time, capped at created + 90 days', () => {
    const closed = (state: 'completed' | 'cancelled' | 'return_rts') =>
      computePiiExpiresAt({
        state,
        createdAt: T0,
        lastEditedAt: null,
        terminalAt: at(10 * DAY),
      });
    for (const state of ['completed', 'cancelled', 'return_rts'] as const) {
      expect(closed(state)).toEqual(at(40 * DAY));
    }
    // Terminal time late in the order's life: the 90-day cap wins.
    expect(
      computePiiExpiresAt({
        state: 'completed',
        createdAt: T0,
        lastEditedAt: null,
        terminalAt: at(80 * DAY),
      })
    ).toEqual(at(90 * DAY));
    // Active order (no terminal anchor) still expires at the hard cap.
    expect(
      computePiiExpiresAt({
        state: 'processing',
        createdAt: T0,
        lastEditedAt: at(50 * DAY),
        terminalAt: null,
      })
    ).toEqual(at(90 * DAY));
    // Terminal state without a recorded terminal time falls back to the cap.
    expect(
      computePiiExpiresAt({
        state: 'cancelled',
        createdAt: T0,
        lastEditedAt: null,
        terminalAt: null,
      })
    ).toEqual(at(90 * DAY));
  });

  it('anchors drafts on the last edit, caps them, and gates readability', () => {
    const draft = (lastEditedAt: Date | null) =>
      computePiiExpiresAt({
        state: 'draft',
        createdAt: T0,
        lastEditedAt,
        terminalAt: at(1 * DAY),
      });
    expect(draft(at(5 * DAY))).toEqual(at(35 * DAY));
    expect(draft(null)).toEqual(at(30 * DAY));
    expect(draft(at(70 * DAY))).toEqual(at(90 * DAY));

    const expiresAt = at(30 * DAY);
    expect(isPiiReadable(expiresAt, at(30 * DAY - 1))).toBe(true);
    expect(isPiiReadable(expiresAt, at(30 * DAY))).toBe(false);
    expect(isPiiReadable(expiresAt, at(31 * DAY))).toBe(false);
    expect(isPiiReadable(null, T0)).toBe(false);
    expect(ORDER_PII_PURGE_BATCH).toBe(200);
  });
});

describe('source freshness and deadline display (D1)', () => {
  it('marks actionable provider data stale only after 60 minutes', () => {
    const asOf = T0;
    const stale = (state: Parameters<typeof isSourceStale>[0], ms: number) =>
      isSourceStale(state, false, asOf, at(ms));
    for (const state of ['ready', 'processing', 'ready_to_handover'] as const) {
      expect(stale(state, 60 * MIN)).toBe(false);
      expect(stale(state, 60 * MIN + 1)).toBe(true);
    }
    // Non-actionable states, manual orders never stale; unknown age is stale.
    expect(stale('shipped', 5 * DAY)).toBe(false);
    expect(stale('completed', 5 * DAY)).toBe(false);
    expect(stale('draft', 5 * DAY)).toBe(false);
    expect(isSourceStale('ready', true, asOf, at(5 * DAY))).toBe(false);
    expect(isSourceStale('ready', false, null, T0)).toBe(true);
    // As-of is the freshest of event and refresh time.
    expect(sourceDataAsOf(at(MIN), at(5 * MIN))).toEqual(at(5 * MIN));
    expect(sourceDataAsOf(at(9 * MIN), at(5 * MIN))).toEqual(at(9 * MIN));
    expect(sourceDataAsOf(null, at(MIN))).toEqual(at(MIN));
    expect(sourceDataAsOf(null, null)).toBeNull();
    // Data per HH:mm in WIB (UTC+7), across midnight.
    expect(wibClock(new Date('2026-01-01T09:05:00Z'))).toBe('16:05');
    expect(wibClock(new Date('2026-01-01T17:30:00Z'))).toBe('00:30');

    // Deadlines: Tanpa SLA (manual) vs Tenggat belum tersedia (provider).
    expect(deadlineDisplay(true, null, T0)).toEqual({ kind: 'no_sla' });
    expect(deadlineDisplay(false, null, T0)).toEqual({ kind: 'unavailable' });
    expect(deadlineDisplay(false, at(95 * MIN), T0)).toEqual({
      kind: 'remaining',
      hours: 1,
      minutes: 35,
    });
    expect(deadlineDisplay(false, T0, at(7 * MIN + 30000))).toEqual({
      kind: 'overdue',
      minutes: 7,
    });
    expect(deadlineDisplay(false, T0, T0)).toEqual({
      kind: 'remaining',
      hours: 0,
      minutes: 0,
    });
  });
});
