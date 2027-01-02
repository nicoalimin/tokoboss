import { aggregateParentOrder, isShippedOrLater } from '@tokoboss/domain';
import type { BasketRecord } from './basket-types';
import { orderVersionConflict } from './order-errors';
import type { OrderRecord } from './order-types';
import type {
  CancelBasketData,
  planOrderLineCancel,
} from './plan-order-line-cancel';

/** RFC 08 row 45b: pure basket and parent state changes for a cancel plan. */
export function orderLineCancelState(
  order: OrderRecord,
  previous: OrderRecord,
  baskets: readonly CancelBasketData[],
  plan: ReturnType<typeof planOrderLineCancel>,
  now: Date
) {
  const updates: { basket: BasketRecord; patch: Partial<BasketRecord> }[] = [];
  const milestones = baskets.map(({ basket: b, lines }) => {
    const next = lines.map(
      (l) => plan.changes.find((c) => c.line.id === l.id)?.next ?? l
    );
    let state = b.state;
    if (plan.changes.some((c) => c.basket.id === b.id)) {
      const open = next.reduce(
        (n, l) => n + l.qty - l.shippedQty - l.cancelledQty,
        0
      );
      const shipped = next.some((l) => l.shippedQty > 0);
      if (open === 0) state = shipped ? 'shipped' : 'cancelled';
      else if (state === 'ready_to_handover') state = 'processing';
      const cleared = { labelStatus: null, awbNo: null, pickupStatus: null };
      const patch = {
        state,
        updatedAt: now,
        ...(state === 'shipped' ? {} : cleared),
      };
      updates.push({ basket: b, patch });
    }
    return { state, shippedQty: next.reduce((n, l) => n + l.shippedQty, 0) };
  });
  const agg = aggregateParentOrder(plan.orderLines, milestones);
  if (!agg) throw orderVersionConflict();
  let state = order.state;
  if (plan.changes.length && !isShippedOrLater(order.state)) {
    if (agg.milestone) state = agg.milestone;
    else if (order.state === 'cancelled') {
      const prev = previous.state;
      state =
        prev && prev !== 'cancelled' && !isShippedOrLater(prev)
          ? prev
          : (milestones.find(
              (m) =>
                m.state &&
                !['cancelled'].includes(m.state) &&
                !isShippedOrLater(m.state)
            )?.state ?? 'processing');
    }
  }
  let terminalAt = order.terminalAt;
  if (state === 'cancelled') terminalAt ??= now;
  else if (order.state === 'cancelled') terminalAt = null;
  return { updates, patch: { state, terminalAt, updatedAt: now } };
}
