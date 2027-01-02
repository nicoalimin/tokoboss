import type * as A from './basket-allocation-access';
import {
  basketAllocationWriter,
  type MoveBasketAllocationStockDeps,
} from './basket-allocation-writer';
import { releaseBasketStock } from './release-basket-stock';
import { reserveBasketStock } from './reserve-basket-stock';

/** RFC 08 row 43d: release source, then reserve destination; inside a tx. */
export async function moveBasketAllocationStock(
  deps: MoveBasketAllocationStockDeps,
  i: A.AllocateBasketWarehouseInput,
  p: A.PreparedAllocation
): Promise<A.AllocationLine[]> {
  const b = p.basket;
  const stock = basketAllocationWriter(deps, p);
  const scope = {
    workspaceId: i.workspaceId,
    orderId: i.orderId,
    basketId: i.basketId,
    keyPrefix: `allocation:${i.basketId}:${b.version}`,
    actorId: i.ctx.userId,
    correlationId: i.correlationId,
  };
  const mapped = p.lines.flatMap(({ line, variantId }) =>
    variantId ? [{ line, variantId }] : []
  );
  if (b.warehouseId) {
    await releaseBasketStock(stock, {
      ...scope,
      warehouseId: b.warehouseId,
      lines: mapped
        .filter(({ line }) => line.reservedQty > 0)
        .map(({ line, variantId }) => ({
          line,
          variantId,
          // Compute release of all current reservations; cancels no units.
          next: { orderedQty: line.qty, cancelledQty: line.qty, shippedQty: 0 },
        })),
    });
  }
  const results = await reserveBasketStock(stock, {
    ...scope,
    warehouseId: i.warehouseId,
    lines: mapped.map(({ line, variantId }) => ({
      line: { ...line, reservedQty: 0, shortageQty: 0 },
      variantId,
    })),
  });
  const reserved = new Map(results.map((r) => [r.basketLineId, r]));
  return p.lines.map(({ line, variantId }) => {
    const r = reserved.get(line.id);
    return {
      basketLineId: line.id,
      orderLineId: line.orderLineId,
      variantId,
      releasedQty: line.reservedQty,
      reservedQty: r?.reserveQty ?? 0,
      shortageQty:
        r?.shortageQty ?? line.qty - line.shippedQty - line.cancelledQty,
    };
  });
}
