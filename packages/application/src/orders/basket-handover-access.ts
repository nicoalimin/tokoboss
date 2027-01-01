import { classifyProviderOrderStatus } from '@tokoboss/domain';
import type { WorkspaceContext } from '../tenancy/tenancy-types';
import type * as B from './basket-types';
import * as access from './order-access';
import * as err from './order-errors';
import type * as P from './order-ports';
import type { OrderRecord } from './order-types';
import { refreshOrderSource } from './refresh-order-source';
import type * as Refresh from './refresh-order-source-types';

export interface BasketHandoverAccessDeps {
  orders: Pick<P.OrderStore, 'find' | 'listLines'>;
  baskets: Pick<P.BasketStore, 'listByOrder' | 'listLines'>;
  refresh: Refresh.RefreshOrderSourceDeps;
  /** True only for an existing upload owned by this workspace. */
  evidenceExists(workspaceId: string, uploadId: string): Promise<boolean>;
}
export interface ConfirmBasketHandoverInput extends Omit<
  Refresh.RefreshOrderSourceInput,
  'actorId'
> {
  ctx: WorkspaceContext;
  basketId: string;
  expectedVersion: number;
  evidenceUploadId: string | null;
}
export interface BasketHandoverAccess {
  order: OrderRecord;
  basket: B.BasketRecord;
  evidenceUploadId: string;
}

/** RFC 08 row 41 first half: scope, role, evidence and mandatory refresh. */
export async function basketHandoverAccess(
  deps: BasketHandoverAccessDeps,
  i: ConfirmBasketHandoverInput
): Promise<BasketHandoverAccess> {
  const { workspaceId, orderId, basketId, ctx } = i;
  const key = { workspaceId, orderId };
  const load = async () => {
    if (ctx.workspaceId !== workspaceId) throw err.orderNotFound();
    const order = await deps.orders.find(key);
    const all = await deps.baskets.listByOrder(key);
    const b = all.find((x) => x.id === basketId);
    if (
      !order ||
      order.workspaceId !== workspaceId ||
      b?.workspaceId !== workspaceId ||
      b.orderId !== orderId ||
      !access.inWarehouseScope(ctx, b.warehouseId)
    )
      throw err.orderNotFound();
    return { order, basket: b };
  };
  let { order, basket } = await load();
  access.assertOrderRole(ctx, access.ORDER_MANAGE_ROLES);
  if (basket.handoverAt !== null)
    return { order, basket, evidenceUploadId: '' };
  if (basket.version !== i.expectedVersion) throw err.orderVersionConflict();
  const evidenceUploadId = i.evidenceUploadId ?? '';
  if (
    !evidenceUploadId.trim() ||
    !(await deps.evidenceExists(workspaceId, evidenceUploadId))
  )
    throw err.orderError(
      'ORDER_CHECKS_INCOMPLETE',
      'Bukti serah terima wajib.'
    );
  if (order.source !== 'manual') {
    const { connectionId, ids, externalLocationId, correlationId } = i;
    const actorId = ctx.userId;
    const r = await refreshOrderSource(deps.refresh, {
      ...key,
      connectionId,
      ids,
      externalLocationId,
      actorId,
      correlationId,
    });
    if (r.kind === 'not_found') throw err.orderNotFound();
    if (!['applied', 'ingested', 'manual_only'].includes(r.kind)) {
      const conflict = r.kind === 'stale' || r.kind === 'attention';
      throw err.orderError(
        conflict ? 'ORDER_VERSION_CONFLICT' : 'ORDER_SOURCE_UNAVAILABLE',
        'Data sumber tidak dapat dikonfirmasi. Muat ulang basket.'
      );
    }
    ({ order, basket } = await load());
    if (basket.handoverAt !== null) return { order, basket, evidenceUploadId };
  }
  const status =
    order.source === 'manual'
      ? null
      : classifyProviderOrderStatus(order.source, order.rawStatus);
  if ([order.state, basket.state, status].includes('cancelled'))
    throw err.orderError('ORDER_TRANSITION_INVALID', 'Pesanan dibatalkan.');
  if (basket.version !== i.expectedVersion) throw err.orderVersionConflict();
  return { order, basket, evidenceUploadId };
}
