import * as D from '@tokoboss/domain';
import {
  basketAllocationAccess,
  type AllocateBasketWarehouseInput,
  type BasketAllocationAccessDeps,
  type PreparedAllocation,
} from './basket-allocation-access';
import {
  orderNotFound,
  orderError,
  orderVersionConflict,
} from './order-errors';

/** RFC 08 row 43b: validate basket lines and resolve pinned variants. */
export async function prepareBasketAllocation(
  deps: BasketAllocationAccessDeps,
  i: AllocateBasketWarehouseInput
): Promise<PreparedAllocation> {
  const p = await basketAllocationAccess(deps, i);
  const { workspaceId, orderId, basketId } = i;
  const byId = new Map(
    (await deps.orders.listLines({ workspaceId, orderId }))
      .filter((l) => l.workspaceId === workspaceId && l.orderId === orderId)
      .map((l) => [l.id, l])
  );
  const lines: PreparedAllocation['lines'] = [];
  const used = new Set<string>();
  let openTotal = 0;
  for (const line of await deps.baskets.listLines({ workspaceId, basketId })) {
    if (line.workspaceId !== workspaceId || line.basketId !== basketId)
      throw orderNotFound();
    if (line.shippedQty !== 0 || line.unpostedQty !== 0)
      throw orderError(
        'ORDER_TRANSITION_INVALID',
        'Alokasi gudang hanya sebelum serah terima.'
      );
    const ol = byId.get(line.orderLineId);
    const open = line.qty - line.shippedQty - line.cancelledQty;
    if (
      !ol ||
      used.has(ol.id) ||
      !D.isValidBasketLine(line) ||
      !D.isValidLineQuantities(ol) ||
      open > D.outstandingQty(ol)
    )
      throw orderVersionConflict();
    used.add(ol.id);
    openTotal += open;
    const variantId =
      ol.mappingState === 'mapped' && ol.variantId ? ol.variantId : null;
    if (line.reservedQty > 0 && (!variantId || !p.basket.warehouseId))
      throw orderVersionConflict();
    lines.push({ line, variantId });
  }
  if (openTotal === 0)
    throw orderError(
      'ORDER_TRANSITION_INVALID',
      'Basket tidak memiliki item untuk dialokasikan.'
    );
  return { ...p, lines };
}
