import { ensureFreshAccessToken } from '../integrations/ensure-fresh-access-token';
import { applyOrderSnapshotChange } from './apply-order-snapshot-change';
import { ingestOrderSnapshot } from './ingest-order-snapshot';
import { mapOrderSnapshot } from './order-snapshot-mapper';
import {
  collectOrderRefreshStock,
  gateOrderSourceRefresh,
  orderSourceConnectorContext,
  pickOrderSnapshot,
} from './prepare-order-source-refresh';
import {
  isManualOnlyOrder,
  refreshedOrderOf,
  withStampedOrder,
  type RefreshOrderSourceDeps as Deps,
  type RefreshOrderSourceInput as Input,
  type RefreshOrderSourceResult as Result,
} from './refresh-order-source-types';

/** On-request source refresh of one stored order (RFC 08 row 40f, D1). */
export async function refreshOrderSource(
  deps: Deps,
  i: Input
): Promise<Result> {
  const { workspaceId, orderId, connectionId, ids } = i;
  const key = { workspaceId, orderId };
  const existing = await deps.orders.find(key);
  if (!existing) return { kind: 'not_found' };
  if (isManualOnlyOrder(existing)) return { kind: 'manual_only' };
  const token = await ensureFreshAccessToken(deps.tokens, i);
  if (token.status !== 'fresh') return { kind: token.status };
  const { connection, credentials } = token;
  const c = deps.connectorFor(connection.provider);
  const get = c?.getOrderSnapshots?.bind(c);
  const g = gateOrderSourceRefresh({
    order: existing,
    connection,
    supportsSnapshots: !!get,
  });
  if (g.kind !== 'fetch') return g;
  if (!get) return { kind: 'manual_only' };
  const sid = existing.sourceOrderId ?? '';
  const snaps = await get(
    orderSourceConnectorContext(connection, credentials),
    [sid]
  );
  const snapshot = pickOrderSnapshot(snaps, sid);
  if (!snapshot) return { kind: 'not_returned' };
  const now = deps.now();
  const input = { workspaceId, snapshot, existing, ids, now };
  const mapped = mapOrderSnapshot(input);
  const baskets = await deps.baskets.listByOrder(key);
  let result: Result;
  if (baskets.length === 0) {
    const { externalLocationId, correlationId } = i;
    const ing = { ...mapped, connectionId, externalLocationId, correlationId };
    const done = await ingestOrderSnapshot(deps.ingest, ing);
    result = { kind: 'ingested', order: done.order };
  } else {
    const existingLines = await deps.orders.listLines(key);
    const basketLines = (
      await Promise.all(
        baskets.map((b) =>
          deps.baskets.listLines({ workspaceId, basketId: b.id })
        )
      )
    ).flat();
    const stock = collectOrderRefreshStock({
      baskets,
      basketLines,
      existingLines,
    });
    const { warehouseId } = stock;
    const availableByVariant = new Map<string, number>();
    for (const v of warehouseId ? stock.variantIds : [])
      availableByVariant.set(v, await deps.freeQty(v, warehouseId));
    const a = { ...i, ...stock, mapped, existing, existingLines };
    result = await applyOrderSnapshotChange(deps.apply, {
      ...a,
      availableByVariant,
    });
  }
  const expectedVersion = refreshedOrderOf(result, existing).version;
  const patch = { lastSourceRefreshAt: now };
  const order = await deps.orders.update({ ...key, expectedVersion, patch });
  return withStampedOrder(result, order);
}
