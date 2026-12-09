import {
  computePiiExpiresAt,
  resolveProviderOrderStatus,
  type MarketplaceOrderSnapshot,
} from '@tokoboss/domain';
import type { BuyerPii, OrderLineRecord, OrderRecord } from './order-types';

export interface OrderSnapshotIds {
  orderId: string;
  /** Id for a new line; ignored by the upsert for an existing source line. */
  lineId(sourceLineId: string): string;
}

/** Pure: provider snapshot → order, lines, PII (RFC 08 row 40a, D1/D5). */
export function mapOrderSnapshot(i: {
  workspaceId: string;
  snapshot: MarketplaceOrderSnapshot;
  existing: OrderRecord | null;
  ids: OrderSnapshotIds;
  now: Date;
}): { order: OrderRecord; lines: OrderLineRecord[]; pii: BuyerPii | null } {
  const { workspaceId, snapshot: s, existing: e, ids, now } = i;
  const status = resolveProviderOrderStatus(s.provider, s.rawStatus);
  const orderId = e?.id ?? ids.orderId;
  const state = status.targetState ?? e?.state ?? null;
  const createdAt = e?.createdAt ?? s.orderedAt ?? now;
  const order: OrderRecord = {
    id: orderId,
    workspaceId,
    source: s.provider,
    providerStoreId: s.providerStoreId,
    sourceOrderId: s.sourceOrderId,
    state,
    rawStatus: s.rawStatus,
    statusMapped: status.statusMapped,
    isHistorical: e?.isHistorical ?? false,
    sourceEventAt: s.sourceUpdatedAt ?? e?.sourceEventAt ?? null,
    sourceRevision: s.sourceRevision ?? e?.sourceRevision ?? null,
    lastSourceRefreshAt: e?.lastSourceRefreshAt ?? null,
    shipByAt: s.shipByAt ?? e?.shipByAt ?? null,
    fulfilledOutside: e?.fulfilledOutside ?? false,
    detailPending: false,
    terminalAt: e?.terminalAt ?? null,
    version: e?.version ?? 1,
    createdAt,
    updatedAt: now,
  };
  const lines: OrderLineRecord[] = s.lines.map((l) => ({
    id: ids.lineId(l.sourceLineId),
    workspaceId,
    orderId,
    sourceLineId: l.sourceLineId,
    channel: s.provider,
    shopExtId: s.providerStoreId,
    platformSkuId: l.platformSkuId,
    storeSkuText: l.storeSkuText,
    variantId: null,
    skuCodeSnapshot: null,
    mappingId: null,
    mappingState: 'needs_mapping',
    orderedQty: l.qty,
    cancelledQty: 0,
    shippedQty: 0,
    version: 1,
    createdAt: now,
    updatedAt: now,
  }));
  const p = s.buyerPii;
  const pii: BuyerPii | null = p && {
    orderId,
    workspaceId,
    name: p.name,
    phone: p.phone,
    address: p.shippingAddress,
    piiExpiresAt: computePiiExpiresAt({
      state: state ?? 'awaiting_payment',
      createdAt,
      lastEditedAt: null,
      terminalAt: e?.terminalAt ?? null,
    }),
  };
  return { order, lines, pii };
}
