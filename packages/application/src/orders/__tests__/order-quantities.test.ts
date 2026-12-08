import {
  aggregateParentOrder,
  areBasketsDisjoint,
  isValidBasketLine,
  isValidLineQuantities,
  outstandingQty,
  releaseOnReduction,
  type BasketLineQuantities,
  type OrderLineQuantities,
} from '@tokoboss/domain';
import { describe, expect, it } from 'vitest';

/**
 * US07 §3.1 / §3.3.6 line quantities and parent aggregate (UTA-43 / RFC 08
 * row 18, domain rows 7a + 7b). The domain package has no test runner, so
 * these are covered here.
 */
const line = (
  orderedQty: number,
  cancelledQty: number,
  shippedQty: number
): OrderLineQuantities => ({ orderedQty, cancelledQty, shippedQty });

const basket = (
  qty: number,
  shippedQty: number,
  cancelledQty: number,
  reservedQty: number,
  shortageQty = 0
): BasketLineQuantities => ({
  qty,
  shippedQty,
  cancelledQty,
  reservedQty,
  shortageQty,
});

describe('order line quantities and parent aggregate', () => {
  it('splits 5 units into 2 shipped + 2 reserved + 1 cancelled without double counting', () => {
    const split = line(5, 1, 2);
    expect(isValidLineQuantities(split)).toBe(true);
    expect(outstandingQty(split)).toBe(2);
    const shippedBasket = basket(2, 2, 0, 0);
    const openBasket = basket(3, 0, 1, 2);
    expect(isValidBasketLine(shippedBasket)).toBe(true);
    expect(isValidBasketLine(openBasket)).toBe(true);
    expect(areBasketsDisjoint(split, [shippedBasket, openBasket])).toBe(true);

    // reserved is a subset of outstanding, never an extra quantity
    expect(isValidBasketLine(basket(3, 0, 1, 3))).toBe(false);
    expect(isValidBasketLine(basket(3, 0, 1, 1, 2))).toBe(false);
    expect(isValidBasketLine(basket(3, 0, 1, 1, 1))).toBe(true);
    // the whole order copied into each basket is not a disjoint split
    const copy = basket(5, 2, 1, 2);
    expect(areBasketsDisjoint(split, [copy, copy])).toBe(false);
    expect(areBasketsDisjoint(split, [shippedBasket, shippedBasket])).toBe(
      false
    );
    expect(areBasketsDisjoint(split, [shippedBasket, basket(3, 0, 0, 3)])).toBe(
      false
    );
    // cancelled + shipped + outstanding = ordered; no negative or fractional qty
    expect(isValidLineQuantities(line(5, 3, 3))).toBe(false);
    expect(isValidLineQuantities(line(5, -1, 2))).toBe(false);
    expect(isValidLineQuantities(line(5, 0.5, 2))).toBe(false);
    expect(isValidLineQuantities(line(5, 5, 0))).toBe(true);
  });

  it('labels partial progress and sets a parent milestone only when every remaining unit reached it', () => {
    const agg = aggregateParentOrder;
    expect(agg([line(5, 1, 2)], [{ state: 'shipped', shippedQty: 2 }])).toEqual(
      {
        milestone: null,
        progress: 'partially_shipped',
        partialCancel: true,
        returnOverlay: false,
      }
    );
    const all = [line(5, 1, 4)];
    expect(
      agg(all, [
        { state: 'delivered', shippedQty: 2 },
        { state: 'shipped', shippedQty: 2 },
      ])
    ).toMatchObject({ milestone: 'shipped', progress: null });
    expect(
      agg(all, [
        { state: 'completed', shippedQty: 2 },
        { state: 'delivered', shippedQty: 2 },
      ])
    ).toMatchObject({
      milestone: 'delivered',
      progress: 'partially_completed',
    });
    // partly shipped, partly cancelled keeps history + badge, never CANCELLED
    expect(
      agg(all, [
        { state: 'completed', shippedQty: 2 },
        { state: 'completed', shippedQty: 2 },
      ])
    ).toEqual({
      milestone: 'completed',
      progress: null,
      partialCancel: true,
      returnOverlay: false,
    });
    // all cancelled pre-ship → CANCELLED, no partial-cancel badge
    expect(agg([line(5, 5, 0)], [])).toMatchObject({
      milestone: 'cancelled',
      partialCancel: false,
    });
    // a return overlays the preserved shipment history
    expect(
      agg(all, [
        { state: 'return_rts', shippedQty: 2 },
        { state: 'completed', shippedQty: 2 },
      ])
    ).toMatchObject({ milestone: 'shipped', returnOverlay: true });
    // invalid lines or baskets claiming more than shipped → null
    expect(agg([], [])).toBeNull();
    expect(agg([line(5, 3, 3)], [])).toBeNull();
    expect(agg(all, [{ state: 'processing', shippedQty: 2 }])).toBeNull();
    expect(agg([line(5, 1, 2)], [{ state: 'shipped', shippedQty: 3 }])).toBe(
      null
    );
  });

  it('releases only the still-reserved unshipped delta on reduction or partial cancel', () => {
    // qty reduction 5 → 3 with 5 reserved releases 2
    expect(releaseOnReduction(line(5, 0, 0), line(3, 0, 0), 5)).toBe(2);
    // partial cancel of 1 unshipped unit (2 shipped, 3 reserved) releases 1
    expect(releaseOnReduction(line(5, 0, 2), line(5, 1, 2), 3)).toBe(1);
    // shipped units are consumed, not released: 4 reserved, 2 ship + 1 cancel
    expect(releaseOnReduction(line(5, 0, 0), line(5, 1, 2), 4)).toBe(0);
    // a shortage absorbs the reduction before any reserved unit is released
    expect(releaseOnReduction(line(5, 0, 2), line(5, 1, 2), 2)).toBe(0);
    // reducing to exactly the shipped quantity releases every reserved unit
    expect(releaseOnReduction(line(5, 0, 2), line(2, 0, 2), 3)).toBe(3);
    // regressed shipped or reduction below shipped is rejected
    expect(releaseOnReduction(line(5, 0, 2), line(5, 0, 1), 3)).toBeNull();
    expect(releaseOnReduction(line(5, 0, 2), line(1, 0, 2), 3)).toBeNull();
  });
});
