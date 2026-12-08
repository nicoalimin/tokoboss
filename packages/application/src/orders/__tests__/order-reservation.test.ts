import {
  compareFirstCome,
  planDispatch,
  planReservation,
  type FirstComeKey,
} from '@tokoboss/domain';
import { describe, expect, it } from 'vitest';

/**
 * US07 D4 reservation / dispatch plans (UTA-43 / RFC 08 row 19, domain row 8).
 * The domain package has no test runner, so order-reservation is covered here.
 */
const at = (iso: string): Date => new Date(iso);

describe('order reservation plans', () => {
  it('reserves min(available, need) and records the rest as shortage', () => {
    expect(planReservation(2, 3)).toEqual({ reserveQty: 2, shortageQty: 1 });
    expect(planReservation(5, 3)).toEqual({ reserveQty: 3, shortageQty: 0 });
    expect(planReservation(3, 3)).toEqual({ reserveQty: 3, shortageQty: 0 });
    expect(planReservation(0, 3)).toEqual({ reserveQty: 0, shortageQty: 3 });
    // Negative available (after a count) never reserves below zero.
    expect(planReservation(-2, 3)).toEqual({ reserveQty: 0, shortageQty: 3 });
    expect(planReservation(4, 0)).toEqual({ reserveQty: 0, shortageQty: 0 });
    expect(planReservation(2, -1)).toBeNull();
    expect(planReservation(2, 1.5)).toBeNull();
    expect(planReservation(1.5, 2)).toBeNull();
  });

  it('orders first-come by provider event time, then source order id', () => {
    const keys: FirstComeKey[] = [
      { sourceEventAt: at('2026-12-01T10:05:00Z'), sourceOrderId: 'B-1' },
      { sourceEventAt: at('2026-12-01T10:00:00Z'), sourceOrderId: 'A-9' },
      { sourceEventAt: at('2026-12-01T10:00:00Z'), sourceOrderId: 'A-10' },
      { sourceEventAt: at('2026-12-01T09:59:59Z'), sourceOrderId: 'Z-1' },
    ];
    const sorted = [...keys].sort(compareFirstCome);
    // Tie-break compares code units, so 'A-10' sorts before 'A-9'.
    expect(sorted.map((k) => k.sourceOrderId)).toEqual([
      'Z-1',
      'A-10',
      'A-9',
      'B-1',
    ]);
    const a = keys[1]!;
    const b = keys[2]!;
    expect(compareFirstCome(a, b)).toBeGreaterThan(0);
    expect(compareFirstCome(b, a)).toBeLessThan(0);
    expect(compareFirstCome(a, { ...a })).toBe(0);

    // Two orders need 2 each with 2 available: the earlier one is covered.
    let available = 2;
    const plans = sorted.slice(1, 3).map((k) => {
      const plan = planReservation(available, 2)!;
      available -= plan.reserveQty;
      return { id: k.sourceOrderId, ...plan };
    });
    expect(plans).toEqual([
      { id: 'A-10', reserveQty: 2, shortageQty: 0 },
      { id: 'A-9', reserveQty: 0, shortageQty: 2 },
    ]);
  });

  it('posts external SHIPPED up to stock and leaves the shortfall unposted', () => {
    // External SHIPPED with no reservation and only 2 available.
    expect(
      planDispatch({ shipQty: 3, reservedQty: 0, availableQty: 2 })
    ).toEqual({ deductQty: 2, releaseReservedQty: 0, unpostedQty: 1 });
    // 2 reserved, nothing else available: 1 unit stays unposted.
    expect(
      planDispatch({ shipQty: 3, reservedQty: 2, availableQty: 0 })
    ).toEqual({ deductQty: 2, releaseReservedQty: 2, unpostedQty: 1 });
    // Fully reserved shipment posts everything.
    expect(
      planDispatch({ shipQty: 3, reservedQty: 3, availableQty: 0 })
    ).toEqual({ deductQty: 3, releaseReservedQty: 3, unpostedQty: 0 });
    // Partial shipment releases only the shipped units' reservation.
    expect(
      planDispatch({ shipQty: 1, reservedQty: 2, availableQty: 0 })
    ).toEqual({ deductQty: 1, releaseReservedQty: 1, unpostedQty: 0 });
    // Negative available never drives stock further below zero.
    expect(
      planDispatch({ shipQty: 2, reservedQty: 0, availableQty: -1 })
    ).toEqual({ deductQty: 0, releaseReservedQty: 0, unpostedQty: 2 });
    // Only an explicit negative exception posts the full shortfall.
    expect(
      planDispatch({
        shipQty: 3,
        reservedQty: 0,
        availableQty: 2,
        negativeException: true,
      })
    ).toEqual({ deductQty: 3, releaseReservedQty: 0, unpostedQty: 0 });
    expect(
      planDispatch({ shipQty: -1, reservedQty: 0, availableQty: 2 })
    ).toBeNull();
    expect(
      planDispatch({ shipQty: 2, reservedQty: 1.5, availableQty: 2 })
    ).toBeNull();
    expect(
      planDispatch({ shipQty: 2, reservedQty: 0, availableQty: 0.5 })
    ).toBeNull();
  });
});
