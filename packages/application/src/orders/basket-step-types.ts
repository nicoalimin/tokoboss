import * as D from '@tokoboss/domain';
import type { WorkspaceContext } from '../tenancy/tenancy-types';
import type * as B from './basket-types';
import * as access from './order-access';
import * as err from './order-errors';
import type * as P from './order-ports';

type BasketKey = { workspaceId: string; basketId: string };
export interface RecordBasketStepDeps {
  tx: P.OrderTx;
  now: P.OrderClock;
  orders: Pick<P.OrderStore, 'find' | 'listLines'>;
  baskets: P.BasketStore & {
    /** All timeline events of the basket, oldest first. */
    listEvents(i: BasketKey): Promise<B.BasketEventRecord[]>;
    appendEvent(
      e: Omit<B.BasketEventRecord, 'id' | 'createdAt'>
    ): Promise<void>;
  };
  /** True only for an existing upload owned by this workspace. */
  evidenceExists(workspaceId: string, uploadId: string): Promise<boolean>;
}
type BaseInput = BasketKey & {
  orderId: string;
  ctx: WorkspaceContext;
  expectedVersion: number;
  correlationId: string | null;
};
export type RecordBasketStepInput = BaseInput &
  (
    | { step: 'label_manual'; awbNo: string; uploadId?: string | null }
    | { step: 'photo'; uploadId: string }
    | { step: 'pack' | 'pickup_arranged' }
  );

/** RFC 08 row 42a1: access, version and current checklist; read-only. */
export async function basketStepAccess(
  deps: RecordBasketStepDeps,
  i: BaseInput
) {
  const { workspaceId, orderId, basketId, ctx } = i;
  if (ctx.workspaceId !== workspaceId) throw err.orderNotFound();
  const order = await deps.orders.find({ workspaceId, orderId });
  const b = (await deps.baskets.listByOrder({ workspaceId, orderId })).find(
    (x) => x.id === basketId
  );
  if (
    !order ||
    order.workspaceId !== workspaceId ||
    b?.workspaceId !== workspaceId ||
    b.orderId !== orderId ||
    !access.inWarehouseScope(ctx, b.warehouseId)
  )
    throw err.orderNotFound();
  access.assertOrderRole(ctx, access.ORDER_EXECUTE_ROLES);
  if (b.version !== i.expectedVersion) throw err.orderVersionConflict();
  const allowed = ['ready', 'processing', 'ready_to_handover'];
  const cancelled =
    order.source !== 'manual' &&
    D.classifyProviderOrderStatus(order.source, order.rawStatus) ===
      'cancelled';
  if (
    cancelled ||
    order.isHistorical ||
    order.detailPending ||
    b.handoverAt !== null ||
    b.postingState !== 'none' ||
    !allowed.includes(order.state ?? '') ||
    !allowed.includes(b.state ?? '')
  )
    throw err.orderError(
      'ORDER_TRANSITION_INVALID',
      'Langkah basket tidak tersedia.'
    );
  const done: D.BasketStepRecord[] = [];
  for (const e of await deps.baskets.listEvents({ workspaceId, basketId })) {
    if (e.workspaceId !== workspaceId || e.basketId !== basketId)
      throw err.orderNotFound();
    if (e.action === 'checks_invalidated') done.length = 0;
    else if (
      e.actorId !== null &&
      (D.BASKET_STEPS as readonly string[]).includes(e.action)
    )
      done.push({ step: e.action as D.BasketStep, actorId: e.actorId });
  }
  return { order, basket: b, done };
}
