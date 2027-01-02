import type * as B from './basket-types';
import {
  basketAllocationWriter,
  type MoveBasketAllocationStockDeps as Stock,
} from './basket-allocation-writer';
import type {
  CancelAccessDeps,
  CancelOrderLinesInput,
  loadOrderLineCancel,
} from './load-order-line-cancel';
import type * as P from './order-ports';
import type { orderLineCancelState } from './order-line-cancel-state';
import type { OrderLineRecord } from './order-types';
import type { planOrderLineCancel } from './plan-order-line-cancel';
import { releaseBasketStock } from './release-basket-stock';
import type { RefreshOrderSourceDeps } from './refresh-order-source-types';

type Key = { workspaceId: string; orderId: string };
export interface CancelOrderLinesDeps extends CancelAccessDeps, Stock {
  tx: P.OrderTx;
  now: P.OrderClock;
  refresh: RefreshOrderSourceDeps;
  orders: Pick<P.OrderStore, 'find' | 'listLines' | 'update'>;
  baskets: P.BasketStore & {
    /** Saves cancellations; throws on a stale line version. */
    saveCancel(
      key: Key,
      lines: B.BasketLineRecord[],
      orderLines: OrderLineRecord[]
    ): Promise<void>;
    appendEvent(
      e: Omit<B.BasketEventRecord, 'id' | 'createdAt'>
    ): Promise<void>;
  };
  audit(e: {
    workspaceId: string;
    action: 'order.cancelled';
    actorId: string;
    correlationId: string | null;
    payload: Record<string, unknown>;
  }): Promise<void>;
}

/** RFC 08 row 45e: persist a validated cancellation; call inside a transaction. */
export async function writeOrderLineCancel(
  deps: CancelOrderLinesDeps,
  i: CancelOrderLinesInput,
  cur: Awaited<ReturnType<typeof loadOrderLineCancel>>,
  plan: ReturnType<typeof planOrderLineCancel>,
  s: ReturnType<typeof orderLineCancelState>
) {
  const { workspaceId, orderId, correlationId } = i;
  const key = { workspaceId, orderId };
  const { order } = cur;
  const saved = await deps.orders.update({
    ...key,
    expectedVersion: order.version,
    patch: s.patch,
  });
  for (const { basket, patch } of s.updates) {
    const basketId = basket.id;
    await deps.baskets.update({
      workspaceId,
      basketId,
      expectedVersion: basket.version,
      patch,
    });
    const releases = plan.changes.filter(
      (c) => c.basket.id === basketId && c.releaseQty > 0
    );
    if (releases.length) {
      const p = { order, basket, reason: i.reason.trim(), lines: [] };
      await releaseBasketStock(basketAllocationWriter(deps, p), {
        ...key,
        basketId,
        warehouseId: basket.warehouseId!,
        lines: releases.map((c) => ({
          line: c.line,
          variantId: c.variantId!,
          next: { ...c.next, orderedQty: c.line.qty },
        })),
        keyPrefix: `cancel:${orderId}:${order.version}`,
        actorId: i.ctx.userId,
        correlationId,
      });
    }
  }
  if (plan.changes.length)
    await deps.baskets.saveCancel(
      key,
      plan.changes.map((c) => c.next),
      plan.orderLines.filter((l, n) => l !== cur.orderLines[n])
    );
  return saved;
}
