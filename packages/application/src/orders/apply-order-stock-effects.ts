import type { OrderStockWriter } from './order-stock-ports';
import type { PlannedQuantityEffect } from './plan-order-quantity-effects';
import type { StockEffectRecord } from './stock-effect-types';

/** Applies a planned effect list through the writer (RFC 08 row 36a-2). */
export async function applyOrderStockEffects(
  writer: OrderStockWriter,
  i: {
    workspaceId: string;
    orderId: string;
    basketId: string | null;
    warehouseId: string;
    effects: PlannedQuantityEffect[];
    /** Stable per snapshot version; replays reuse the same keys. */
    keyPrefix: string;
    actorId: string | null;
    correlationId: string | null;
  }
): Promise<StockEffectRecord[]> {
  const { effects, keyPrefix, ...scope } = i;
  const records: StockEffectRecord[] = [];
  // Sequential: releases are listed first and must land before reserves.
  for (const [n, e] of effects.entries()) {
    records.push(
      await writer.apply({
        ...scope,
        orderLineId: e.orderLineId,
        variantId: e.variantId,
        effectType: e.effect,
        qty: e.qty,
        idempotencyKey: `${keyPrefix}:${n}:${e.effect}:${e.orderLineId}`,
      })
    );
  }
  return records;
}
