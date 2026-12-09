import { describe, expect, it } from 'vitest';
import {
  ManualDraftConfirmSchema,
  ManualDraftUpdateSchema,
  OrderBasketBuyerSchema,
  OrderBasketSplitSchema,
  OrderCancelLinesSchema,
} from '@tokoboss/contracts';

/**
 * US07 / RFC 08 row 26: order wire-contract validation (rows 22b, 23, 24).
 * Lives in web because @tokoboss/contracts has no test runner (CoS decision
 * 2026-10-28); relocated from packages/contracts/src/__tests__. Pure Zod.
 */
const V = { expectedVersion: 1 };

describe('order schemas: whole-unit quantities', () => {
  it('rejects zero, negative and fractional qty on split, cancel and draft items', () => {
    for (const qty of [0, -1, 1.5]) {
      const lines = [{ lineId: 'l1', qty }];
      expect(OrderBasketSplitSchema.safeParse({ lines, ...V }).success).toBe(
        false
      );
      expect(
        OrderCancelLinesSchema.safeParse({ lines, reason: 'oos', ...V }).success
      ).toBe(false);
      const items = [{ variantId: 'v1', qty }];
      expect(ManualDraftUpdateSchema.safeParse({ items, ...V }).success).toBe(
        false
      );
    }
    const ok = [{ lineId: 'l1', qty: 2 }];
    expect(OrderBasketSplitSchema.safeParse({ lines: ok, ...V }).success).toBe(
      true
    );
    const dup = [
      { lineId: 'l1', qty: 1 },
      { lineId: 'l1', qty: 1 },
    ];
    expect(OrderBasketSplitSchema.safeParse({ lines: dup, ...V }).success).toBe(
      false
    );
  });

  it('requires reviewed: true and a positive integer expectedVersion on confirm', () => {
    expect(
      ManualDraftConfirmSchema.safeParse({ reviewed: true, ...V }).success
    ).toBe(true);
    expect(
      ManualDraftConfirmSchema.safeParse({ reviewed: false, ...V }).success
    ).toBe(false);
    expect(ManualDraftConfirmSchema.safeParse(V).success).toBe(false);
    expect(ManualDraftConfirmSchema.safeParse({ reviewed: true }).success).toBe(
      false
    );
    for (const expectedVersion of [0, 1.5]) {
      expect(
        ManualDraftConfirmSchema.safeParse({ reviewed: true, expectedVersion })
          .success
      ).toBe(false);
    }
  });

  it('rejects unknown fields on strict objects and keeps buyer PII redacted', () => {
    expect(
      ManualDraftConfirmSchema.safeParse({
        reviewed: true,
        ...V,
        workspaceId: 'w1',
      }).success
    ).toBe(false);
    expect(
      ManualDraftUpdateSchema.safeParse({ ...V, actorId: 'u1' }).success
    ).toBe(false);
    expect(OrderBasketBuyerSchema.safeParse({ redacted: true }).success).toBe(
      true
    );
    expect(
      OrderBasketBuyerSchema.safeParse({ redacted: true, name: 'Budi' }).success
    ).toBe(false);
  });
});
