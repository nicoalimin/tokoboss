import type { OrderRecord } from './order-types';

/** Where a basket split may happen (RFC 08 row 44a). */
export type SplitCapability =
  | { kind: 'local' }
  | { kind: 'provider' }
  | { kind: 'seller_center'; nextStep: 'split_in_seller_center_then_refresh' };

/**
 * Pure gate: manual orders split locally; a marketplace order splits only
 * when the provider confirms package-split support. Otherwise the operator
 * splits in Seller Center and refreshes; no fake local split (US07 reflex 2).
 */
export function splitCapability(i: {
  order: Pick<OrderRecord, 'source'>;
  providerSplitSupported: boolean;
}): SplitCapability {
  if (i.order.source === 'manual') return { kind: 'local' };
  if (i.providerSplitSupported) return { kind: 'provider' };
  return {
    kind: 'seller_center',
    nextStep: 'split_in_seller_center_then_refresh',
  };
}
