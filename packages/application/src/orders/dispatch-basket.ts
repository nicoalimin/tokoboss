import { planDispatch } from '@tokoboss/domain';
import type { BasketLineRecord } from './basket-types';
import type { OrderStockWriter } from './order-stock-ports';

export interface DispatchBasketDeps {
  writer: Pick<OrderStockWriter, 'apply'>;
  /** Free units (on-hand − all reserved) of a variant in the warehouse. */
  freeQty(variantId: string, warehouseId: string): Promise<number>;
}

/** D2 single dispatch conversion per basket line (RFC 08 row 39b). */
export async function dispatchBasket(
  deps: DispatchBasketDeps,
  i: {
    workspaceId: string;
    orderId: string;
    basketId: string;
    warehouseId: string;
    lines: { line: BasketLineRecord; variantId: string }[];
    /** Stable per dispatch; replays reuse the same keys. */
    keyPrefix: string;
    actorId: string | null;
    correlationId: string | null;
  }
): Promise<
  { line: BasketLineRecord; variantId: string; unpostedQty: number }[]
> {
  const { lines, keyPrefix, ...scope } = i;
  const free = new Map<string, number>();
  const out = [];
  for (const { line, variantId } of lines) {
    if (!free.has(variantId)) {
      free.set(variantId, await deps.freeQty(variantId, i.warehouseId));
    }
    const plan = planDispatch({
      shipQty: line.qty - line.shippedQty - line.cancelledQty,
      reservedQty: line.reservedQty,
      availableQty: free.get(variantId) ?? 0,
    });
    if (!plan) throw new Error(`Invalid quantities: basket line ${line.id}`);
    if (plan.deductQty > 0) {
      await deps.writer.apply({
        ...scope,
        orderLineId: line.orderLineId,
        variantId,
        effectType: 'dispatch',
        qty: plan.deductQty,
        idempotencyKey: `${keyPrefix}:dispatch:${line.id}`,
      });
      const used = plan.deductQty - plan.releaseReservedQty;
      free.set(variantId, (free.get(variantId) ?? 0) - used);
    }
    out.push({ line, variantId, unpostedQty: plan.unpostedQty });
  }
  return out;
}
