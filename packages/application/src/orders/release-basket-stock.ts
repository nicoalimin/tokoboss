import { releaseOnReduction, type OrderLineQuantities } from '@tokoboss/domain';
import type { BasketLineRecord } from './basket-types';
import type { OrderStockWriter } from './order-stock-ports';

export interface ReleaseBasketStockDeps {
  writer: Pick<OrderStockWriter, 'apply'>;
}

/** Releases the still-reserved unshipped delta only (RFC 08 row 38). */
export async function releaseBasketStock(
  deps: ReleaseBasketStockDeps,
  i: {
    workspaceId: string;
    orderId: string;
    basketId: string;
    warehouseId: string;
    /** Confirmed new share quantities per line; a cancellation request is not one. */
    lines: {
      line: BasketLineRecord;
      variantId: string;
      next: OrderLineQuantities;
    }[];
    /** Stable per snapshot version; replays reuse the same keys. */
    keyPrefix: string;
    actorId: string | null;
    correlationId: string | null;
  }
): Promise<{ basketLineId: string; releaseQty: number }[]> {
  const { lines, keyPrefix, ...scope } = i;
  const out = [];
  for (const { line, variantId, next } of lines) {
    const prev = { ...line, orderedQty: line.qty };
    const releaseQty = releaseOnReduction(prev, next, line.reservedQty);
    if (releaseQty === null) {
      throw new Error(`Invalid quantities: basket line ${line.id}`);
    }
    if (releaseQty > 0) {
      await deps.writer.apply({
        ...scope,
        orderLineId: line.orderLineId,
        variantId,
        effectType: 'release',
        qty: releaseQty,
        idempotencyKey: `${keyPrefix}:release:${line.id}`,
      });
    }
    out.push({ basketLineId: line.id, releaseQty });
  }
  return out;
}
