import * as D from '@tokoboss/domain';
import type { BasketRecord } from './basket-types';
import type { RecordBasketStepDeps } from './basket-step-types';
import { orderError, orderNotFound } from './order-errors';

/** RFC 08 row 42a2: line checks and the state after recording a step. */
export async function basketStepReadiness(
  deps: RecordBasketStepDeps,
  b: BasketRecord,
  checks: D.RequiredChecks,
  done: readonly D.BasketStepRecord[]
): Promise<D.OrderState> {
  const { workspaceId, orderId } = b;
  const mapped = new Set(
    (await deps.orders.listLines({ workspaceId, orderId }))
      .filter(
        (l) =>
          l.workspaceId === workspaceId &&
          l.orderId === orderId &&
          l.mappingState === 'mapped' &&
          l.variantId
      )
      .map((l) => l.id)
  );
  const lines: D.ReadinessLine[] = [];
  for (const l of await deps.baskets.listLines({
    workspaceId,
    basketId: b.id,
  })) {
    if (l.workspaceId !== workspaceId || l.basketId !== b.id)
      throw orderNotFound();
    if (l.qty > l.cancelledQty)
      lines.push({
        mapped: mapped.has(l.orderLineId),
        shortageQty: l.shortageQty,
      });
  }
  const blockers = D.handoverBlockers({
    state: 'processing',
    warehouseId: b.warehouseId,
    lines,
    checks,
    done,
  });
  if (blockers.includes('shortage'))
    throw orderError('ORDER_STOCK_SHORTAGE', 'Kurang stok.');
  if (blockers.some((x) => x !== 'checks_pending'))
    throw orderError('ORDER_CHECKS_INCOMPLETE', 'Basket belum dapat diproses.');
  return b.state === 'ready_to_handover' || blockers.length === 0
    ? 'ready_to_handover'
    : 'processing';
}
