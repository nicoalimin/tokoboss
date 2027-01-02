import { buildOrderStockKey } from '@tokoboss/domain';
import type { PreparedAllocation } from './basket-allocation-access';
import { orderError, orderVersionConflict } from './order-errors';
import type { StockEffectInput } from './order-stock-ports';
import type { ReserveBasketStockDeps } from './reserve-basket-stock';

export interface MoveBasketAllocationStockDeps extends ReserveBasketStockDeps {
  /** Next D7 per-basket-line sequence for this effect type. */
  nextStockSeq(e: StockEffectInput): Promise<number>;
}

/** RFC 08 row 43c: stock writer with D3 + D7 idempotency keys. */
export function basketAllocationWriter(
  deps: MoveBasketAllocationStockDeps,
  p: PreparedAllocation
): ReserveBasketStockDeps {
  const { order, basket: b } = p;
  const source =
    order.source === 'manual'
      ? ({ provider: 'manual', orderId: order.id } as const)
      : {
          provider: order.source,
          storeId: order.providerStoreId ?? '',
          sourceOrderId: order.sourceOrderId ?? '',
        };
  const stock: ReserveBasketStockDeps = {
    freeQty: (v, w) => deps.freeQty(v, w),
    writer: {
      async apply(e) {
        const idempotencyKey = buildOrderStockKey({
          source,
          lineId: e.orderLineId,
          effect: e.effectType,
          basketNo: b.basketNo,
          seq: await deps.nextStockSeq(e),
        });
        if (!idempotencyKey)
          throw orderError('ORDER_VALIDATION', 'Kunci stok tidak valid.');
        const effect = await deps.writer.apply({ ...e, idempotencyKey });
        const keys = [
          'workspaceId',
          'basketId',
          'orderLineId',
          'variantId',
          'warehouseId',
          'effectType',
          'qty',
        ] as const;
        if (
          effect.idempotencyKey !== idempotencyKey ||
          keys.some((k) => effect[k] !== e[k])
        )
          throw orderVersionConflict();
        return effect;
      },
    },
  };
  return stock;
}
