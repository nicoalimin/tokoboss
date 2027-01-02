import type * as A from './basket-allocation-access';
import type * as B from './basket-types';
import type { RecordBasketStepDeps } from './basket-step-types';
import type { MoveBasketAllocationStockDeps } from './basket-allocation-writer';
import { moveBasketAllocationStock } from './move-basket-allocation-stock';
import { prepareBasketAllocation } from './prepare-basket-allocation';

export interface AllocateBasketWarehouseDeps
  extends
    A.BasketAllocationAccessDeps,
    MoveBasketAllocationStockDeps,
    Pick<RecordBasketStepDeps, 'tx' | 'now'> {
  baskets: Omit<RecordBasketStepDeps['baskets'], 'listEvents'> & {
    /** Saves reservedQty, shortageQty, updatedAt; throws on stale version. */
    saveAllocationLine(line: B.BasketLineRecord): Promise<void>;
  };
  audit(e: {
    workspaceId: string;
    action: 'order.reallocated';
    actorId: string;
    correlationId: string | null;
    payload: {
      orderId: string;
      basketId: string;
      fromWarehouseId: string | null;
      toWarehouseId: string;
      reason: string | null;
      lines: A.AllocationLine[];
    };
  }): Promise<void>;
}

/** RFC 08 row 43e: atomic warehouse confirmation or reallocation. */
export function allocateBasketWarehouse(
  deps: AllocateBasketWarehouseDeps,
  i: A.AllocateBasketWarehouseInput
) {
  return deps.tx(async () => {
    const prepared = await prepareBasketAllocation(deps, i);
    // Keep the source warehouse even if the store mutates the basket in place.
    const p = { ...prepared, basket: { ...prepared.basket } };
    const { order, basket: b } = p;
    const { workspaceId, orderId, basketId, correlationId } = i;
    const actorId = i.ctx.userId;
    const now = deps.now();
    const saved = await deps.baskets.update({
      workspaceId,
      basketId,
      expectedVersion: i.expectedVersion,
      patch: {
        warehouseId: i.warehouseId,
        state: b.state === 'ready_to_handover' ? 'processing' : b.state,
        labelStatus: null,
        awbNo: null,
        pickupStatus: null,
        updatedAt: now,
      },
    });
    const lines = await moveBasketAllocationStock(deps, i, p);
    for (const [n, { reservedQty, shortageQty }] of lines.entries())
      await deps.baskets.saveAllocationLine({
        ...p.lines[n]!.line,
        reservedQty,
        shortageQty,
        updatedAt: now,
      });
    const event = {
      workspaceId,
      basketId,
      actorId,
      rawStatus: order.rawStatus,
      sourceEventAt: order.sourceEventAt,
      evidenceUploadId: null,
      correlationId,
    };
    const timeline: [string, string | null][] = [
      ['warehouse_allocated', b.warehouseId ? 'reallocated' : 'allocated'],
      ['checks_invalidated', saved.state],
    ];
    for (const [action, result] of timeline)
      await deps.baskets.appendEvent({ ...event, action, result });
    await deps.audit({
      workspaceId,
      action: 'order.reallocated',
      actorId,
      correlationId,
      payload: {
        orderId,
        basketId,
        fromWarehouseId: b.warehouseId,
        toWarehouseId: i.warehouseId,
        reason: p.reason,
        lines,
      },
    });
    return { basket: saved, lines };
  });
}
