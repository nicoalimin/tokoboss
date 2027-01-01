import type {
  BasketHandoverAccessDeps,
  ConfirmBasketHandoverInput,
} from './basket-handover-access';
import * as B from './basket-types';
import type { DispatchBasketDeps } from './dispatch-basket';
import { dispatchBasketHandover } from './dispatch-basket-handover';
import type {
  BasketHandoverDispatch,
  BasketHandoverLine,
} from './dispatch-basket-handover';
import type { BasketStore, OrderClock, OrderTx } from './order-ports';
import { prepareBasketHandover } from './prepare-basket-handover';

export interface ConfirmBasketHandoverDeps
  extends BasketHandoverAccessDeps, DispatchBasketDeps {
  tx: OrderTx;
  now: OrderClock;
  baskets: BasketHandoverAccessDeps['baskets'] &
    Pick<BasketStore, 'update'> & {
      /** Updates basket lines and adds shipQty to the corresponding order lines. */
      shipLines(i: {
        workspaceId: string;
        orderId: string;
        basketId: string;
        lines: BasketHandoverLine[];
      }): Promise<void>;
      appendEvent(
        e: Omit<B.BasketEventRecord, 'id' | 'createdAt'>
      ): Promise<void>;
    };
  audit(e: {
    workspaceId: string;
    action: 'order.handover_validated';
    actorId: string;
    correlationId: string | null;
    payload: Omit<BasketHandoverDispatch, 'lines'> & {
      orderId: string;
      basketId: string;
      warehouseId: string;
      evidenceUploadId: string;
    };
  }): Promise<void>;
}

/** RFC 08 row 41d: prepare, dispatch, mark SHIPPED, write timeline and audit. */
export async function confirmBasketHandover(
  deps: ConfirmBasketHandoverDeps,
  i: ConfirmBasketHandoverInput
): Promise<{ kind: 'shipped' | 'replay'; basket: B.BasketRecord }> {
  const p = await prepareBasketHandover(deps, i);
  if (p.kind === 'replay') return { kind: 'replay', basket: p.basket };
  const { order, basket, warehouseId, evidenceUploadId } = p;
  const { workspaceId, correlationId } = i;
  const key = { workspaceId, orderId: order.id, basketId: basket.id };
  const actorId = i.ctx.userId;
  return deps.tx(async () => {
    const now = deps.now();
    const { lines, ...totals } = await dispatchBasketHandover(deps, p, i);
    await deps.baskets.shipLines({ ...key, lines });
    const saved = await deps.baskets.update({
      workspaceId,
      basketId: basket.id,
      expectedVersion: basket.version,
      patch: {
        state: 'shipped',
        handoverAt: now,
        handoverBy: actorId,
        updatedAt: now,
        postingState: totals.postingState,
      },
    });
    await deps.baskets.appendEvent({
      workspaceId,
      basketId: basket.id,
      action: 'handover_validated',
      result: totals.postingState,
      actorId,
      rawStatus: order.rawStatus,
      sourceEventAt: order.sourceEventAt,
      evidenceUploadId,
      correlationId,
    });
    await deps.audit({
      workspaceId,
      action: 'order.handover_validated',
      actorId,
      correlationId,
      payload: {
        orderId: order.id,
        basketId: basket.id,
        warehouseId,
        evidenceUploadId,
        ...totals,
      },
    });
    return { kind: 'shipped', basket: saved };
  });
}
