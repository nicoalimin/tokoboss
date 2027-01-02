import * as D from '@tokoboss/domain';
import type * as B from './basket-types';
import type * as T from './basket-step-types';
import * as access from './order-access';
import * as err from './order-errors';
import type { OrderRecord } from './order-types';

export interface AllocateBasketWarehouseInput {
  workspaceId: string;
  orderId: string;
  basketId: string;
  ctx: T.RecordBasketStepInput['ctx'];
  expectedVersion: number;
  warehouseId: string;
  reason?: string | null;
  correlationId: string | null;
}

export type AllocationLine = Pick<
  B.BasketLineRecord,
  'orderLineId' | 'reservedQty' | 'shortageQty'
> & { basketLineId: string; variantId: string | null; releasedQty: number };

export interface BasketAllocationAccessDeps extends Pick<
  T.RecordBasketStepDeps,
  'orders'
> {
  baskets: Pick<T.RecordBasketStepDeps['baskets'], 'listByOrder' | 'listLines'>;
  /** True only for an active warehouse of this workspace. */
  warehouseActive(workspaceId: string, warehouseId: string): Promise<boolean>;
}

export interface PreparedAllocation {
  order: OrderRecord;
  basket: B.BasketRecord;
  reason: string | null;
  lines: { line: B.BasketLineRecord; variantId: string | null }[];
}

/** RFC 08 row 43a: Manager/Admin access before handover; read-only. */
export async function basketAllocationAccess(
  deps: BasketAllocationAccessDeps,
  i: AllocateBasketWarehouseInput
): Promise<Omit<PreparedAllocation, 'lines'>> {
  const { workspaceId, orderId, basketId, ctx, warehouseId } = i;
  if (ctx.workspaceId !== workspaceId) throw err.orderNotFound();
  const order = await deps.orders.find({ workspaceId, orderId });
  const b = (await deps.baskets.listByOrder({ workspaceId, orderId })).find(
    (x) => x.id === basketId
  );
  if (
    !order ||
    order.id !== orderId ||
    order.workspaceId !== workspaceId ||
    b?.workspaceId !== workspaceId ||
    b.orderId !== orderId ||
    !access.inWarehouseScope(ctx, b.warehouseId)
  )
    throw err.orderNotFound();
  access.assertOrderRole(ctx, access.ORDER_MANAGE_ROLES);
  if (b.version !== i.expectedVersion) throw err.orderVersionConflict();
  const status =
    order.source === 'manual'
      ? null
      : D.classifyProviderOrderStatus(order.source, order.rawStatus);
  const allowed = ['ready', 'processing', 'ready_to_handover'];
  if (
    ['cancelled', 'shipped', 'delivered', 'completed', 'return_rts'].includes(
      status ?? ''
    ) ||
    order.isHistorical ||
    order.fulfilledOutside ||
    order.detailPending ||
    b.handoverAt !== null ||
    b.handoverBy !== null ||
    b.postingState !== 'none' ||
    !allowed.includes(order.state ?? '') ||
    !allowed.includes(b.state ?? '')
  )
    throw err.orderError(
      'ORDER_TRANSITION_INVALID',
      'Alokasi gudang hanya sebelum serah terima.'
    );
  if (
    typeof warehouseId !== 'string' ||
    !warehouseId.trim() ||
    typeof ctx.userId !== 'string' ||
    !ctx.userId.trim() ||
    (i.reason != null && typeof i.reason !== 'string')
  )
    throw err.orderError('ORDER_VALIDATION', 'Alokasi gudang tidak valid.');
  if (!access.inWarehouseScope(ctx, warehouseId)) throw err.orderNotFound();
  if (!(await deps.warehouseActive(workspaceId, warehouseId)))
    throw err.orderError('ORDER_VALIDATION', 'Gudang tidak tersedia.');
  return { order, basket: b, reason: i.reason?.trim() || null };
}
