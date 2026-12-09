import type { BasketLineRecord, BasketPostingState } from './basket-types';
import type { OrderStockWriter } from './order-stock-ports';

export interface DispatchShortfallDeps {
  writer: Pick<OrderStockWriter, 'apply'>;
}

/** Opens a shortfall for dispatch units no stock covers (RFC 08 row 39a). */
export async function dispatchShortfall(
  deps: DispatchShortfallDeps,
  i: {
    workspaceId: string;
    orderId: string;
    basketId: string;
    warehouseId: string;
    /** `unpostedQty` is the caller's `planDispatch` result; 0 opens nothing. */
    lines: { line: BasketLineRecord; variantId: string; unpostedQty: number }[];
    /** Stable per snapshot version; replays reuse the same keys. */
    keyPrefix: string;
    actorId: string | null;
    correlationId: string | null;
  }
): Promise<{ postingState: BasketPostingState; unpostedQty: number }> {
  const { lines, keyPrefix, ...scope } = i;
  let total = 0;
  for (const { line, variantId, unpostedQty } of lines) {
    if (!Number.isInteger(unpostedQty) || unpostedQty < 0) {
      throw new Error(`Invalid quantities: basket line ${line.id}`);
    }
    if (unpostedQty === 0) continue;
    total += unpostedQty;
    await deps.writer.apply({
      ...scope,
      orderLineId: line.orderLineId,
      variantId,
      effectType: 'shortfall_open',
      qty: unpostedQty,
      idempotencyKey: `${keyPrefix}:shortfall_open:${line.id}`,
    });
  }
  return {
    postingState: total > 0 ? 'unposted_shortfall' : 'none',
    unpostedQty: total,
  };
}
