import type { CancelOrderLinesInput } from './load-order-line-cancel';
import { orderLineCancelState } from './order-line-cancel-state';
import { planOrderLineCancel } from './plan-order-line-cancel';
import {
  prepareOrderLineCancel,
  recheckOrderLineCancel,
} from './prepare-order-line-cancel';
import {
  writeOrderLineCancel,
  type CancelOrderLinesDeps,
} from './write-order-line-cancel';

/** RFC 08 row 45f: manual or provider-confirmed cancellation of order lines. */
export async function cancelOrderLines(
  deps: CancelOrderLinesDeps,
  i: CancelOrderLinesInput
) {
  const prep = await prepareOrderLineCancel(deps, i);
  if (prep.kind !== 'ready') return prep;
  const { workspaceId, orderId, correlationId } = i;
  return deps.tx(async () => {
    const cur = await recheckOrderLineCancel(deps, i, prep);
    const { order } = cur;
    const now = deps.now();
    const plan = planOrderLineCancel(cur.orderLines, cur.baskets, i.lines, now);
    const { changes, discrepancies } = plan;
    if (prep.discrepancyOnly && changes.length)
      return { kind: 'seller_center_required' as const };
    const s = orderLineCancelState(
      order,
      prep.before.order,
      cur.baskets,
      plan,
      now
    );
    const saved = await writeOrderLineCancel(deps, i, cur, plan, s);
    const event = (basketId: string, action: string, result: string | null) =>
      deps.baskets.appendEvent({
        workspaceId,
        basketId,
        action,
        result,
        correlationId,
        actorId: i.ctx.userId,
        rawStatus: order.rawStatus,
        sourceEventAt: order.sourceEventAt,
        evidenceUploadId: null,
      });
    for (const { basket, patch } of s.updates) {
      await event(basket.id, 'lines_cancelled', saved.state);
      if (patch.state !== 'shipped')
        await event(basket.id, 'checks_invalidated', patch.state ?? null);
    }
    for (const d of discrepancies) {
      const b =
        cur.baskets.find((x) =>
          x.lines.some(
            (l) => l.orderLineId === d.orderLineId && l.shippedQty > 0
          )
        ) ??
        cur.baskets.find((x) =>
          x.lines.some((l) => l.orderLineId === d.orderLineId)
        );
      if (b)
        await event(
          b.basket.id,
          'cancel_discrepancy',
          `${d.orderLineId}:${d.qty}`
        );
    }
    await deps.audit({
      workspaceId,
      action: 'order.cancelled',
      actorId: i.ctx.userId,
      correlationId,
      payload: {
        orderId,
        reason: i.reason.trim(),
        lines: i.lines.map(({ lineId, qty }) => ({ lineId, qty })),
        discrepancies,
      },
    });
    const kind = changes.length
      ? ('cancelled' as const)
      : ('discrepancy' as const);
    return { kind, order: saved, changes, discrepancies };
  });
}
