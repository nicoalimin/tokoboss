import { buildOrderStockKey } from '@tokoboss/domain';
import type { ConfirmBasketHandoverInput } from './basket-handover-access';
import type { BasketLineRecord } from './basket-types';
import { dispatchBasket } from './dispatch-basket';
import type { DispatchBasketDeps } from './dispatch-basket';
import { dispatchShortfall } from './dispatch-shortfall';
import { orderError } from './order-errors';
import type { StockEffectInput } from './order-stock-ports';
import type { PreparedBasketHandover } from './prepare-basket-handover';

export type ReadyBasketHandover = Extract<
  PreparedBasketHandover,
  { kind: 'ready' }
>;

export interface BasketHandoverLine extends Pick<
  BasketLineRecord,
  'orderLineId' | 'shippedQty' | 'reservedQty' | 'unpostedQty'
> {
  basketLineId: string;
  expectedVersion: number;
  shipQty: number;
  variantId: string;
}

export interface BasketHandoverDispatch {
  postingState: 'posted' | 'unposted_shortfall';
  shippedQty: number;
  unpostedQty: number;
  lines: BasketHandoverLine[];
}

/** RFC 08 row 41c: stock dispatch of a prepared handover; run in a transaction. */
export async function dispatchBasketHandover(
  deps: DispatchBasketDeps,
  p: ReadyBasketHandover,
  i: ConfirmBasketHandoverInput
): Promise<BasketHandoverDispatch> {
  const { order, basket } = p;
  const source =
    order.source === 'manual'
      ? ({ provider: 'manual', orderId: order.id } as const)
      : {
          provider: order.source,
          storeId: order.providerStoreId ?? '',
          sourceOrderId: order.sourceOrderId ?? '',
        };
  const stock: DispatchBasketDeps = {
    freeQty: (v, w) => deps.freeQty(v, w),
    writer: {
      apply(e: StockEffectInput) {
        const idempotencyKey = buildOrderStockKey({
          source,
          lineId: e.orderLineId,
          effect: e.effectType,
          basketNo: basket.basketNo,
          seq: 1,
        });
        if (!idempotencyKey)
          throw orderError('ORDER_VALIDATION', 'Kunci stok tidak valid.');
        return deps.writer.apply({ ...e, idempotencyKey });
      },
    },
  };
  const scope = {
    workspaceId: i.workspaceId,
    orderId: order.id,
    basketId: basket.id,
    warehouseId: p.warehouseId,
    keyPrefix: `handover:${basket.id}`,
    actorId: i.ctx.userId,
    correlationId: i.correlationId,
  };
  const dispatched = await dispatchBasket(stock, { ...scope, lines: p.lines });
  const short = await dispatchShortfall(stock, {
    ...scope,
    lines: dispatched,
  });
  const lines = dispatched.map(({ line, variantId, unpostedQty }) => {
    const shipQty = line.qty - line.shippedQty - line.cancelledQty;
    return {
      basketLineId: line.id,
      orderLineId: line.orderLineId,
      expectedVersion: line.version,
      variantId,
      shipQty,
      shippedQty: line.shippedQty + shipQty,
      reservedQty: Math.max(0, line.reservedQty - shipQty),
      unpostedQty: line.unpostedQty + unpostedQty,
    };
  });
  return {
    postingState: short.unpostedQty > 0 ? 'unposted_shortfall' : 'posted',
    shippedQty: lines.reduce((sum, l) => sum + l.shipQty, 0),
    unpostedQty: short.unpostedQty,
    lines,
  };
}
