import type { MarketplaceProvider } from '../entities/marketplace-connection';

/**
 * Order data shapes for the optional `MarketplaceConnector` order methods
 * (UTA-43 / US07, RFC 08 row 14). Adapters fill these from provider order
 * APIs. Buyer PII travels only in `MarketplaceBuyerPii` and is sealed on
 * arrival (D5); every other field is PII-free.
 */

/** Fulfilment-needed buyer data only; sealed into `order_buyer_pii`. */
export interface MarketplaceBuyerPii {
  readonly name: string | null;
  readonly phone: string | null;
  readonly shippingAddress: string | null;
}

/** One source line; the Store SKU tuple is built by the adapter. */
export interface MarketplaceOrderSnapshotLine {
  readonly sourceLineId: string;
  readonly externalItemId: string;
  readonly platformSkuId: string;
  /** Display hint only; mapping never matches on it (row 33). */
  readonly storeSkuText: string | null;
  readonly title: string | null;
  readonly qty: number;
}

/** One provider package (shipment unit) and the source lines it holds. */
export interface MarketplaceOrderPackage {
  readonly externalPackageId: string;
  readonly rawStatus: string | null;
  readonly trackingNumber: string | null;
  readonly sourceLineIds: readonly string[];
}

/** Full order state as the provider reports it now. */
export interface MarketplaceOrderSnapshot {
  readonly provider: MarketplaceProvider;
  readonly providerStoreId: string;
  readonly sourceOrderId: string;
  /** Provider status string, kept verbatim (D1 maps it, row 6). */
  readonly rawStatus: string;
  readonly orderedAt: Date | null;
  /** Provider update time; feeds the `source_event_at` guard. */
  readonly sourceUpdatedAt: Date | null;
  readonly shipByAt: Date | null;
  /** Provider revision counter when it has one, else null. */
  readonly sourceRevision: number | null;
  readonly lines: readonly MarketplaceOrderSnapshotLine[];
  readonly packages: readonly MarketplaceOrderPackage[];
  /** Null when the provider withheld it or the scope lacks it. */
  readonly buyerPii: MarketplaceBuyerPii | null;
}

/** PII-free open-order reference; details come from `getOrderSnapshots`. */
export interface MarketplaceOpenOrderRef {
  readonly sourceOrderId: string;
  readonly rawStatus: string | null;
  readonly sourceUpdatedAt: Date | null;
}

export interface MarketplaceOpenOrdersPage {
  readonly orders: readonly MarketplaceOpenOrderRef[];
  readonly nextCursor: string | null;
}

/** Package an arrange-shipment or shipping-document call targets. */
export interface MarketplaceShipmentTarget {
  readonly sourceOrderId: string;
  readonly externalPackageId: string | null;
}

export type MarketplaceShipmentOutcome =
  'arranged' | 'label_ready' | 'unknown' | 'unsupported';

/** `unknown` = re-check the package before any retry (row 47a). */
export interface MarketplaceShipmentResult {
  readonly outcome: MarketplaceShipmentOutcome;
  readonly trackingNumber: string | null;
  readonly documentUrl: string | null;
  readonly providerCode: string | null;
}
