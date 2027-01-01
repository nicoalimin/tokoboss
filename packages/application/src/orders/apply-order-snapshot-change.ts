import type { OrderMappingReader, OrderStore, OrderTx } from './order-ports';
import type { OrderPiiStore, OrderStockWriter } from './order-stock-ports';
import type { BuyerPii, OrderLineRecord, OrderRecord } from './order-types';
import { applyOrderStockEffects } from './apply-order-stock-effects';
import { mergeOrderSnapshotLines } from './merge-order-snapshot-lines';
import { pinOrderLineMappings } from './pin-order-line-mappings';
import {
  planOrderTransitionChange,
  type OrderTransitionDecision,
} from './plan-order-transition';
import type { StockEffectRecord } from './stock-effect-types';

export interface ApplyOrderSnapshotChangeDeps {
  tx: OrderTx;
  orders: Pick<OrderStore, 'upsert'>;
  mappings: OrderMappingReader;
  pii: Pick<OrderPiiStore, 'upsert'>;
  stock: OrderStockWriter;
}

export type AppliedOrderSnapshotChange =
  | Exclude<OrderTransitionDecision, { kind: 'apply' }>
  | { kind: 'applied'; order: OrderRecord; effects: StockEffectRecord[] };

/** Applies a mapOrderSnapshot result to an existing order (RFC 08 row 40c). */
export function applyOrderSnapshotChange(
  deps: ApplyOrderSnapshotChangeDeps,
  i: {
    mapped: {
      order: OrderRecord;
      lines: OrderLineRecord[];
      pii: BuyerPii | null;
    };
    existing: OrderRecord;
    existingLines: OrderLineRecord[];
    reservedByLine: ReadonlyMap<string, number>;
    availableByVariant: ReadonlyMap<string, number>;
    warehouseId: string;
    basketId: string | null;
    actorId: string | null;
    correlationId: string | null;
  }
): Promise<AppliedOrderSnapshotChange> {
  const { existing: e, mapped } = i;
  return deps.tx(async () => {
    const pinned = await pinOrderLineMappings(deps, {
      workspaceId: e.workspaceId,
      lines: mapped.lines,
    });
    const { lines, changes } = mergeOrderSnapshotLines({ ...i, pinned });
    const order = { ...mapped.order, id: e.id };
    const decision = planOrderTransitionChange({
      currentState: e.state,
      incomingState: order.state ?? e.state ?? 'awaiting_payment',
      storedRevision: e.sourceRevision,
      incomingRevision: order.sourceRevision,
      storedEventAt: e.sourceEventAt,
      incomingEventAt: order.sourceEventAt,
      lines: changes,
    });
    if (decision.kind !== 'apply') return decision;
    const { to: state, fulfilledOutside, effects } = decision;
    const saved = await deps.orders.upsert(
      { ...order, state, fulfilledOutside },
      lines
    );
    if (mapped.pii) await deps.pii.upsert(mapped.pii);
    const rev = order.sourceRevision ?? order.sourceEventAt?.getTime();
    const done = await applyOrderStockEffects(deps.stock, {
      workspaceId: e.workspaceId,
      orderId: e.id,
      basketId: i.basketId,
      warehouseId: i.warehouseId,
      effects,
      keyPrefix: `snapshot:${e.id}:${rev ?? e.version}`,
      actorId: i.actorId,
      correlationId: i.correlationId,
    });
    return { kind: 'applied', order: saved, effects: done };
  });
}
