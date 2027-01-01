import type {
  MarketplaceConnectorContext,
  MarketplaceCredentials,
  MarketplaceOrderSnapshot,
} from '@tokoboss/domain';
import type { ConnectionRecord } from '../integrations/integration-port-inputs';
import type { BasketLineRecord, BasketRecord } from './basket-types';
import type { OrderLineRecord, OrderRecord } from './order-types';

export type OrderSourceRefreshGate =
  { kind: 'manual_only' } | { kind: 'paused' } | { kind: 'fetch' };

/** Pure gate (RFC 08 row 40d): manual/Blibli/no source id/unsupported → manual_only; paused import or unstamped cutover → paused. */
export function gateOrderSourceRefresh(i: {
  order: Pick<OrderRecord, 'source' | 'sourceOrderId'>;
  connection: Pick<
    ConnectionRecord,
    'provider' | 'orderImportEnabled' | 'orderAccountingCutoverAt'
  >;
  supportsSnapshots: boolean;
}): OrderSourceRefreshGate {
  const { order: o, connection: c } = i;
  if (o.source === 'manual' || o.source === 'blibli' || !o.sourceOrderId)
    return { kind: 'manual_only' };
  if (c.provider === 'blibli' || !i.supportsSnapshots)
    return { kind: 'manual_only' };
  if (!c.orderImportEnabled || !c.orderAccountingCutoverAt)
    return { kind: 'paused' };
  return { kind: 'fetch' };
}

/** Pure: connector call context for one store. */
export function orderSourceConnectorContext(
  c: ConnectionRecord,
  credentials: MarketplaceCredentials
): MarketplaceConnectorContext {
  const { providerStoreId, providerAccountId, shopCipher } = c;
  const shop = { providerStoreId, providerAccountId, shopCipher };
  return {
    provider: c.provider,
    credentials,
    shop: { ...shop, storeName: c.storeName, region: c.region },
  };
}

/** Pure: the snapshot for this source order, else null. */
export const pickOrderSnapshot = (
  snapshots: readonly MarketplaceOrderSnapshot[],
  sourceOrderId: string | null
): MarketplaceOrderSnapshot | null =>
  snapshots.find((s) => s.sourceOrderId === sourceOrderId) ?? null;

/** Pure: reserved units per order line across baskets, stored variant ids, and the basket/warehouse apply targets. */
export function collectOrderRefreshStock(i: {
  baskets: BasketRecord[];
  basketLines: BasketLineRecord[];
  existingLines: OrderLineRecord[];
}) {
  const reservedByLine = new Map<string, number>();
  for (const l of i.basketLines)
    reservedByLine.set(
      l.orderLineId,
      (reservedByLine.get(l.orderLineId) ?? 0) + l.reservedQty
    );
  const ids = i.existingLines.map((l) => l.variantId);
  const variantIds = [...new Set(ids.filter((v): v is string => !!v))];
  const [first] = i.baskets;
  return {
    reservedByLine,
    variantIds,
    basketId: first?.id ?? null,
    warehouseId: first?.warehouseId ?? '',
  };
}
