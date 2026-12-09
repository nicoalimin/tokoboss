import { planReservation } from '@tokoboss/domain';
import type { BasketLineRecord } from './basket-types';
import type { OrderStockWriter } from './order-stock-ports';

export interface ReserveBasketStockDeps {
  writer: Pick<OrderStockWriter, 'apply'>;
  /** Free units (on-hand − all reserved) of a variant in the warehouse. */
  freeQty(variantId: string, warehouseId: string): Promise<number>;
}

/** D4 first-come reserve per basket line; the rest is shortage (RFC 08 row 37). */
export async function reserveBasketStock(
  deps: ReserveBasketStockDeps,
  i: {
    workspaceId: string;
    orderId: string;
    basketId: string;
    warehouseId: string;
    /** Basket lines in first-come order, each with its pinned variant. */
    lines: { line: BasketLineRecord; variantId: string }[];
    /** Stable per snapshot version; replays reuse the same keys. */
    keyPrefix: string;
    actorId: string | null;
    correlationId: string | null;
  }
): Promise<
  { basketLineId: string; reserveQty: number; shortageQty: number }[]
> {
  const { lines, keyPrefix, ...scope } = i;
  const free = new Map<string, number>();
  const out = [];
  for (const { line, variantId } of lines) {
    if (!free.has(variantId)) {
      free.set(variantId, await deps.freeQty(variantId, i.warehouseId));
    }
    const open = line.qty - line.shippedQty - line.cancelledQty;
    const plan = planReservation(
      free.get(variantId) ?? 0,
      open - line.reservedQty
    );
    if (!plan) throw new Error(`Invalid quantities: basket line ${line.id}`);
    if (plan.reserveQty > 0) {
      await deps.writer.apply({
        ...scope,
        orderLineId: line.orderLineId,
        variantId,
        effectType: 'reserve',
        qty: plan.reserveQty,
        idempotencyKey: `${keyPrefix}:reserve:${line.id}`,
      });
      free.set(variantId, (free.get(variantId) ?? 0) - plan.reserveQty);
    }
    out.push({ basketLineId: line.id, ...plan });
  }
  return out;
}
