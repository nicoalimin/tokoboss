import * as D from '@tokoboss/domain';
import type { WorkspaceContext } from '../tenancy/tenancy-types';
import * as access from './order-access';
import * as err from './order-errors';
import type { BasketStore, OrderStore } from './order-ports';

export interface ResolveBasketShortageInput {
  workspaceId: string;
  orderId: string;
  basketId: string;
  ctx: WorkspaceContext;
  expectedVersion: number;
  reason: string;
  correlationId: string | null;
}
export interface BasketShortageAccessDeps {
  orders: Pick<OrderStore, 'find' | 'listLines'>;
  baskets: Pick<BasketStore, 'listByOrder' | 'listLines'>;
}

/** RFC 08 row 46a2: Manager/Admin access to one pre-ship basket; read-only. */
export async function loadBasketShortage(
  deps: BasketShortageAccessDeps,
  i: ResolveBasketShortageInput
) {
  const { workspaceId: w, orderId: o, basketId, ctx, reason } = i;
  const key = { workspaceId: w, orderId: o };
  const need = (ok: unknown) => {
    if (!ok) throw err.orderNotFound();
  };
  const preShip = (): never => {
    throw err.orderError(
      'ORDER_TRANSITION_INVALID',
      'Percobaan stok hanya sebelum pengiriman.'
    );
  };
  need(ctx.workspaceId === w);
  const order = await deps.orders.find(key);
  const all = await deps.baskets.listByOrder(key);
  const b = all.find((x) => x.id === basketId);
  if (
    !order ||
    order.id !== o ||
    order.workspaceId !== w ||
    b?.workspaceId !== w ||
    b.orderId !== o ||
    !access.inWarehouseScope(ctx, b.warehouseId)
  )
    throw err.orderNotFound();
  access.assertOrderRole(ctx, access.ORDER_MANAGE_ROLES);
  if (b.version !== i.expectedVersion) throw err.orderVersionConflict();
  const r = typeof reason === 'string' ? reason.trim() : '';
  if (!r || r.length > 500 || !ctx.userId?.trim())
    throw err.orderError('ORDER_VALIDATION', 'Percobaan stok tidak valid.');
  const status =
    order.source === 'manual'
      ? null
      : D.classifyProviderOrderStatus(order.source, order.rawStatus);
  const closed = 'cancelled shipped delivered completed return_rts'.split(' ');
  const allowed = ['ready', 'processing', 'ready_to_handover'];
  if (
    closed.includes(status ?? '') ||
    order.isHistorical ||
    order.fulfilledOutside ||
    order.detailPending ||
    [b.handoverAt, b.handoverBy].some((x) => x !== null) ||
    b.postingState !== 'none' ||
    ![order.state, b.state].every((s) => allowed.includes(s ?? ''))
  )
    preShip();
  const warehouseId = b.warehouseId;
  if (!warehouseId)
    throw err.orderError('ORDER_VALIDATION', 'Gudang tidak tersedia.');
  const orderLines = await deps.orders.listLines(key);
  need(orderLines.every((l) => l.workspaceId === w && l.orderId === o));
  const loaded = await deps.baskets.listLines({ workspaceId: w, basketId });
  need(loaded.every((l) => l.workspaceId === w && l.basketId === basketId));
  if (loaded.some((l) => l.shippedQty !== 0 || l.unpostedQty !== 0)) preShip();
  const used = new Set<string>();
  const lines = loaded.map((line) => {
    const orderLine = orderLines.find((l) => l.id === line.orderLineId);
    if (
      !orderLine ||
      used.has(orderLine.id) ||
      !D.isValidBasketLine(line) ||
      !D.isValidLineQuantities(orderLine) ||
      line.qty - line.cancelledQty > D.outstandingQty(orderLine)
    )
      throw err.orderVersionConflict();
    used.add(orderLine.id);
    return { line, orderLine };
  });
  return { order, basket: b, warehouseId, lines };
}
