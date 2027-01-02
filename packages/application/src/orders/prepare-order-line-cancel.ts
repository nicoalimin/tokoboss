import { resolveProviderOrderStatus } from '@tokoboss/domain';
import {
  loadOrderLineCancel,
  type CancelAccessDeps,
  type CancelOrderLinesInput,
} from './load-order-line-cancel';
import * as err from './order-errors';
import { refreshOrderSource } from './refresh-order-source';
import type { RefreshOrderSourceDeps } from './refresh-order-source-types';

/** RFC 08 row 45d: marketplace refresh; only a confirmed cancel may apply. */
export async function prepareOrderLineCancel(
  deps: CancelAccessDeps & { refresh: RefreshOrderSourceDeps },
  i: CancelOrderLinesInput
) {
  const before = await loadOrderLineCancel(deps, i);
  if (before.order.version !== i.expectedVersion)
    throw err.orderVersionConflict();
  const ready = (version: number, discrepancyOnly = false) => ({
    kind: 'ready' as const,
    before,
    version,
    discrepancyOnly,
  });
  if (before.order.source === 'manual') return ready(i.expectedVersion);
  const { workspaceId, orderId, connectionId, ids, correlationId } = i;
  if (connectionId && ids) {
    const actorId = i.ctx.userId;
    const r = await refreshOrderSource(deps.refresh, {
      workspaceId,
      orderId,
      connectionId,
      ids,
      correlationId,
      externalLocationId: null,
      actorId,
    });
    if (r.kind === 'not_found') throw err.orderNotFound();
    if (r.kind === 'stale') throw err.orderVersionConflict();
    if (r.kind === 'applied') {
      const { source, rawStatus, statusMapped, version } = r.order;
      if (
        source !== 'manual' &&
        statusMapped &&
        resolveProviderOrderStatus(source, rawStatus).targetState ===
          'cancelled'
      ) {
        // Refresh already released stock for a quantity change: reconcile first.
        if (r.effects.some((e) => e.effectType === 'release'))
          throw err.orderVersionConflict();
        return ready(version);
      }
    } else if (r.kind === 'attention' && r.reason === 'illegal_transition') {
      // A provider cancel after shipment is an illegal transition and is not
      // stored. Only shipped quantities may proceed, as return candidates.
      return ready(i.expectedVersion, true);
    } else if (
      !['applied', 'ingested', 'manual_only', 'attention'].includes(r.kind)
    )
      throw err.orderError(
        'ORDER_SOURCE_UNAVAILABLE',
        'Data sumber tidak dapat dikonfirmasi. Muat ulang basket.'
      );
  }
  return { kind: 'seller_center_required' as const };
}

/** Reload inside the transaction and reject any concurrent change. */
export async function recheckOrderLineCancel(
  deps: CancelAccessDeps,
  i: CancelOrderLinesInput,
  p: {
    before: Awaited<ReturnType<typeof loadOrderLineCancel>>;
    version: number;
  }
) {
  const cur = await loadOrderLineCancel(deps, i);
  const versions = (d: typeof cur) =>
    d.baskets
      .map(({ basket: b }) => `${b.id}:${b.version}`)
      .sort()
      .join();
  if (
    cur.order.version !== p.version ||
    cur.order.source !== p.before.order.source ||
    versions(cur) !== versions(p.before)
  )
    throw err.orderVersionConflict();
  return cur;
}
