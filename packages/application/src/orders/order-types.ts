import type { MarketplaceProvider, OrderState } from '@tokoboss/domain';

/** US07 order records (RFC 08 row 27a): mirrors of drizzle 0026 and 0028. */
export type OrderSource = MarketplaceProvider | 'manual';

/** One orders row. `state` is null while the provider status is unmapped. */
export interface OrderRecord {
  id: string;
  workspaceId: string;
  source: OrderSource;
  providerStoreId: string | null;
  sourceOrderId: string | null;
  state: OrderState | null;
  rawStatus: string | null;
  statusMapped: boolean;
  isHistorical: boolean;
  sourceEventAt: Date | null;
  sourceRevision: number | null;
  lastSourceRefreshAt: Date | null;
  shipByAt: Date | null;
  fulfilledOutside: boolean;
  detailPending: boolean;
  terminalAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** One order_lines row; variant, SKU code and mapping are pinned at intake. */
export interface OrderLineRecord {
  id: string;
  workspaceId: string;
  orderId: string;
  sourceLineId: string;
  channel: MarketplaceProvider | null;
  shopExtId: string | null;
  platformSkuId: string | null;
  storeSkuText: string | null;
  variantId: string | null;
  skuCodeSnapshot: string | null;
  mappingId: string | null;
  mappingState: 'mapped' | 'needs_mapping';
  orderedQty: number;
  cancelledQty: number;
  shippedQty: number;
  version: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Decrypted buyer PII (D5). Sealed in order_buyer_pii; never logged. */
export interface BuyerPii {
  orderId: string;
  workspaceId: string;
  name: string | null;
  phone: string | null;
  address: string | null;
  piiExpiresAt: Date;
}
