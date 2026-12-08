import type { MarketplaceProvider } from './marketplace-connection';
import type { OrderState } from './order-state';

/** US07 §3.2 / D1 provider status normalisation (RFC 08 row 6). */
export const PROVIDER_ORDER_STATUS_CLASSES = [
  'awaiting_payment',
  'paid_ready',
  'cancel_request',
  'cancelled',
  'shipped',
  'delivered',
  'completed',
  'return_rts',
  'context',
] as const;

export type ProviderOrderStatusClass =
  (typeof PROVIDER_ORDER_STATUS_CLASSES)[number];
type StatusList = Readonly<Record<string, ProviderOrderStatusClass>>;

/** D1 explicit lists; anything else is `unmapped` (no state/stock effect). */
export const PROVIDER_ORDER_STATUS_MAP: Readonly<
  Record<MarketplaceProvider, StatusList>
> = {
  shopee: {
    UNPAID: 'awaiting_payment',
    READY_TO_SHIP: 'paid_ready',
    PROCESSED: 'context',
    IN_CANCEL: 'cancel_request',
    CANCELLED: 'cancelled',
    SHIPPED: 'shipped',
    COMPLETED: 'completed',
  },
  tiktok_shop: {
    UNPAID: 'awaiting_payment',
    AWAITING_SHIPMENT: 'paid_ready',
    AWAITING_COLLECTION: 'context',
    CANCELLED: 'cancelled',
    IN_TRANSIT: 'shipped',
    DELIVERED: 'delivered',
    COMPLETED: 'completed',
  },
  blibli: {},
};

/** D9: Shopee on at launch; TikTok (row 177) and Blibli (row 182) later. */
export const PROVIDER_ORDER_TRANSITIONS_ENABLED: Readonly<
  Record<MarketplaceProvider, boolean>
> = { shopee: true, tiktok_shop: false, blibli: false };

/** Classes that move the order; cancel_request and context never do. */
export const ORDER_STATE_FOR_STATUS_CLASS: Readonly<
  Partial<Record<ProviderOrderStatusClass, OrderState>>
> = {
  awaiting_payment: 'awaiting_payment',
  paid_ready: 'ready',
  cancelled: 'cancelled',
  shipped: 'shipped',
  delivered: 'delivered',
  completed: 'completed',
  return_rts: 'return_rts',
};

export function classifyProviderOrderStatus(
  provider: MarketplaceProvider,
  rawStatus: string | null
): ProviderOrderStatusClass | 'unmapped' {
  const list = PROVIDER_ORDER_STATUS_MAP[provider];
  if (rawStatus === null || !Object.hasOwn(list, rawStatus)) return 'unmapped';
  return list[rawStatus] ?? 'unmapped';
}

/** statusMapped → orders.status_mapped; targetState null = keep last state. */
export interface ProviderOrderStatusResolution {
  statusClass: ProviderOrderStatusClass | 'unmapped';
  statusMapped: boolean;
  targetState: OrderState | null;
}

export function resolveProviderOrderStatus(
  provider: MarketplaceProvider,
  rawStatus: string | null
): ProviderOrderStatusResolution {
  const statusClass = classifyProviderOrderStatus(provider, rawStatus);
  const enabled = PROVIDER_ORDER_TRANSITIONS_ENABLED[provider];
  if (statusClass === 'unmapped' || !enabled)
    return { statusClass, statusMapped: false, targetState: null };
  const targetState = ORDER_STATE_FOR_STATUS_CLASS[statusClass] ?? null;
  return { statusClass, statusMapped: true, targetState };
}
