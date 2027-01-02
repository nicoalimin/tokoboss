import { isValidBasketLine, planReservation } from '@tokoboss/domain';
import type { BasketLineRecord } from './basket-types';
import { orderError } from './order-errors';
import type { OrderLineRecord } from './order-types';

export interface ShortageRetryPlan {
  basketLineId: string;
  orderLineId: string;
  variantId: string | null;
  /** Additional units to reserve; existing reservations are kept. */
  reserveQty: number;
  /** Resulting basket line quantities. */
  reservedQty: number;
  shortageQty: number;
}

/** D4 reviewed retry: reserve only the recorded shortage (RFC 08 row 46a). */
export function planShortageRetry(
  lines: readonly { line: BasketLineRecord; orderLine: OrderLineRecord }[],
  /** Free units (on-hand − all reserved) per variant in the basket warehouse. */
  availableByVariant: ReadonlyMap<string, number>
): ShortageRetryPlan[] {
  const free = new Map(availableByVariant);
  const seen = new Set<string>();
  const seenOrders = new Set<string>();
  return lines.map(({ line, orderLine: ol }) => {
    if (
      line.orderLineId !== ol.id ||
      line.workspaceId !== ol.workspaceId ||
      seen.has(line.id) ||
      seenOrders.has(ol.id) ||
      !isValidBasketLine(line)
    )
      throw orderError('ORDER_VALIDATION', 'Item percobaan stok tidak valid.');
    seen.add(line.id);
    seenOrders.add(ol.id);
    if (line.shippedQty > 0 || line.unpostedQty > 0)
      throw orderError(
        'ORDER_TRANSITION_INVALID',
        'Percobaan stok hanya sebelum pengiriman.'
      );
    const variantId =
      ol.mappingState === 'mapped' && ol.variantId ? ol.variantId : null;
    if (!variantId || line.shortageQty === 0)
      return {
        basketLineId: line.id,
        orderLineId: ol.id,
        variantId,
        reserveQty: 0,
        reservedQty: line.reservedQty,
        shortageQty: line.shortageQty,
      };
    const available = free.get(variantId) ?? 0;
    const plan = planReservation(available, line.shortageQty);
    if (!plan)
      throw orderError('ORDER_VALIDATION', 'Item percobaan stok tidak valid.');
    free.set(variantId, available - plan.reserveQty);
    return {
      basketLineId: line.id,
      orderLineId: ol.id,
      variantId,
      reserveQty: plan.reserveQty,
      reservedQty: line.reservedQty + plan.reserveQty,
      shortageQty: plan.shortageQty,
    };
  });
}
