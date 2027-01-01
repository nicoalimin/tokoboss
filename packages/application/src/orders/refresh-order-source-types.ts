import type { MarketplaceConnector } from '@tokoboss/domain';
import type {
  AppliedOrderSnapshotChange,
  ApplyOrderSnapshotChangeDeps,
} from './apply-order-snapshot-change';
import type { IngestOrderSnapshotDeps } from './ingest-order-snapshot';
import type { BasketStore, OrderClock, OrderStore } from './order-ports';
import type { OrderSnapshotIds } from './order-snapshot-mapper';
import type { OrderRecord } from './order-types';
import type { RefreshConnectionTokensDeps } from '../integrations/refresh-connection-tokens';

/** Ports for the on-request source refresh orchestrator (RFC 08 row 40e). */
export interface RefreshOrderSourceDeps {
  tokens: RefreshConnectionTokensDeps;
  connectorFor(provider: OrderRecord['source']): MarketplaceConnector | null;
  orders: Pick<OrderStore, 'find' | 'listLines' | 'update'>;
  baskets: Pick<BasketStore, 'listByOrder' | 'listLines'>;
  /** Free units (on-hand − all reserved) of a variant in the warehouse. */
  freeQty(variantId: string, warehouseId: string): Promise<number>;
  apply: ApplyOrderSnapshotChangeDeps;
  ingest: IngestOrderSnapshotDeps;
  now: OrderClock;
}

export interface RefreshOrderSourceInput {
  workspaceId: string;
  orderId: string;
  connectionId: string;
  ids: OrderSnapshotIds;
  externalLocationId: string | null;
  actorId: string | null;
  correlationId: string | null;
}

export type RefreshOrderSourceResult =
  | { kind: 'not_found' | 'manual_only' | 'paused' | 'not_returned' }
  | { kind: 'needs_reauth' | 'unavailable' | 'retry_later' }
  | { kind: 'ingested'; order: OrderRecord }
  | AppliedOrderSnapshotChange;

/** Pure: true when the stored order can never be refreshed from a provider (manual, Blibli, or no source order id). */
export function isManualOnlyOrder(
  o: Pick<OrderRecord, 'source' | 'sourceOrderId'>
): boolean {
  return o.source === 'manual' || o.source === 'blibli' || !o.sourceOrderId;
}

/** Pure: the order row as stored after the refresh step (unchanged for stale/attention results). */
export function refreshedOrderOf(
  result: RefreshOrderSourceResult,
  existing: OrderRecord
): OrderRecord {
  return 'order' in result ? result.order : existing;
}

/** Pure: put the stamped order row back into a result that carries one. */
export function withStampedOrder(
  result: RefreshOrderSourceResult,
  order: OrderRecord
): RefreshOrderSourceResult {
  return 'order' in result ? { ...result, order } : result;
}
