import { basketHandoverAccess } from './basket-handover-access';
import type {
  BasketHandoverAccessDeps,
  ConfirmBasketHandoverInput,
} from './basket-handover-access';
import type { BasketLineRecord, BasketRecord } from './basket-types';
import {
  orderError,
  orderNotFound,
  orderVersionConflict,
} from './order-errors';
import type { OrderRecord } from './order-types';

export type PreparedBasketHandover =
  | { kind: 'replay'; order: OrderRecord; basket: BasketRecord }
  | {
      kind: 'ready';
      order: OrderRecord;
      basket: BasketRecord;
      warehouseId: string;
      evidenceUploadId: string;
      lines: { line: BasketLineRecord; variantId: string; shipQty: number }[];
    };

/** RFC 08 row 41b: access and refresh (41a), then readiness and line checks. */
export async function prepareBasketHandover(
  deps: BasketHandoverAccessDeps,
  i: ConfirmBasketHandoverInput
): Promise<PreparedBasketHandover> {
  const { order, basket, evidenceUploadId } = await basketHandoverAccess(
    deps,
    i
  );
  if (basket.handoverAt !== null) return { kind: 'replay', order, basket };
  const { workspaceId, orderId } = i;
  if (
    order.isHistorical ||
    basket.postingState !== 'none' ||
    basket.state !== 'ready_to_handover' ||
    !order.state ||
    !['ready', 'processing', 'ready_to_handover'].includes(order.state)
  )
    throw orderError(
      'ORDER_TRANSITION_INVALID',
      'Basket belum dapat diserahkan.'
    );
  const byId = new Map(
    (await deps.orders.listLines({ workspaceId, orderId }))
      .filter((l) => l.workspaceId === workspaceId && l.orderId === orderId)
      .map((l) => [l.id, l])
  );
  const lines: {
    line: BasketLineRecord;
    variantId: string;
    shipQty: number;
  }[] = [];
  const used = new Map<string, number>();
  for (const line of await deps.baskets.listLines({
    workspaceId,
    basketId: basket.id,
  })) {
    if (line.workspaceId !== workspaceId || line.basketId !== basket.id)
      throw orderNotFound();
    const shipQty = line.qty - line.shippedQty - line.cancelledQty;
    if (shipQty === 0) continue;
    const ol = byId.get(line.orderLineId);
    if (!ol || ol.mappingState !== 'mapped' || !ol.variantId)
      throw orderError('ORDER_CHECKS_INCOMPLETE', 'SKU belum dipetakan.');
    const total = (used.get(ol.id) ?? 0) + shipQty;
    used.set(ol.id, total);
    if (
      !Number.isInteger(shipQty) ||
      shipQty < 0 ||
      total > ol.orderedQty - ol.shippedQty - ol.cancelledQty
    )
      throw orderVersionConflict();
    if (line.shortageQty !== 0 || line.reservedQty < shipQty)
      throw orderError('ORDER_STOCK_SHORTAGE', 'Kurang stok.');
    lines.push({ line, variantId: ol.variantId, shipQty });
  }
  const warehouseId = basket.warehouseId;
  if (!warehouseId || lines.length === 0)
    throw orderError(
      'ORDER_CHECKS_INCOMPLETE',
      'Basket belum siap diserahkan.'
    );
  return { kind: 'ready', order, basket, warehouseId, evidenceUploadId, lines };
}
