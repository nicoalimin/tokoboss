import type { WorkspaceContext } from '../tenancy/tenancy-types';
import type { BasketStore, OrderStore } from './order-ports';
import * as access from './order-access';
import * as err from './order-errors';
import type { CancelBasketData } from './plan-order-line-cancel';
import type * as Refresh from './refresh-order-source-types';

export interface CancelOrderLinesInput extends Partial<
  Pick<Refresh.RefreshOrderSourceInput, 'connectionId' | 'ids'>
> {
  workspaceId: string;
  orderId: string;
  ctx: WorkspaceContext;
  expectedVersion: number;
  lines: { lineId: string; qty: number }[];
  reason: string;
  correlationId: string | null;
}
export interface CancelAccessDeps {
  orders: Pick<OrderStore, 'find' | 'listLines'>;
  baskets: Pick<BasketStore, 'listByOrder' | 'listLines'>;
}

/** RFC 08 row 45c: Manager/Admin in scope of every affected basket. */
export async function loadOrderLineCancel(
  deps: CancelAccessDeps,
  i: CancelOrderLinesInput
) {
  const { workspaceId: w, orderId: o, ctx } = i;
  const key = { workspaceId: w, orderId: o };
  const need = (ok: unknown) => {
    if (!ok) throw err.orderNotFound();
  };
  need(ctx.workspaceId === w);
  const order = await deps.orders.find(key);
  if (!order || order.id !== o || order.workspaceId !== w)
    throw err.orderNotFound();
  const orderLines = await deps.orders.listLines(key);
  need(orderLines.every((l) => l.workspaceId === w && l.orderId === o));
  const baskets: CancelBasketData[] = [];
  for (const basket of await deps.baskets.listByOrder(key)) {
    need(basket.workspaceId === w && basket.orderId === o);
    const lines = await deps.baskets.listLines({
      workspaceId: w,
      basketId: basket.id,
    });
    need(lines.every((l) => l.workspaceId === w && l.basketId === basket.id));
    baskets.push({ basket, lines });
  }
  const ids = new Set(
    Array.isArray(i.lines) ? i.lines.map((l) => l?.lineId) : []
  );
  const affected = baskets.filter((b) =>
    b.lines.some((l) => ids.has(l.orderLineId))
  );
  const scoped = (affected.length ? affected : baskets).map(
    (b) => b.basket.warehouseId
  );
  need(
    (scoped.length ? scoped : [null]).every((wh) =>
      access.inWarehouseScope(ctx, wh)
    )
  );
  access.assertOrderRole(ctx, access.ORDER_MANAGE_ROLES);
  if (
    typeof i.reason !== 'string' ||
    !i.reason.trim() ||
    i.reason.trim().length > 500 ||
    !ctx.userId?.trim()
  )
    throw err.orderError('ORDER_VALIDATION', 'Pembatalan tidak valid.');
  const unavailable =
    order.isHistorical ||
    order.detailPending ||
    order.fulfilledOutside ||
    !order.state ||
    order.state === 'draft';
  if (unavailable)
    throw err.orderError(
      'ORDER_TRANSITION_INVALID',
      'Pembatalan tidak tersedia.'
    );
  return { order, orderLines, baskets };
}
