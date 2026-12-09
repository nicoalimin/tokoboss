import type { BasketRecord } from './basket-types';
import {
  ingestOrderBaskets,
  type IngestOrderBasketsDeps,
} from './ingest-order-baskets';
import type { OrderMappingReader, OrderStore, OrderTx } from './order-ports';
import type { OrderPiiStore } from './order-stock-ports';
import type { BuyerPii, OrderLineRecord, OrderRecord } from './order-types';
import { pinOrderLineMappings } from './pin-order-line-mappings';

export interface IngestOrderSnapshotDeps {
  tx: OrderTx;
  orders: Pick<OrderStore, 'upsert'>;
  mappings: OrderMappingReader;
  pii: Pick<OrderPiiStore, 'upsert'>;
  baskets: IngestOrderBasketsDeps;
}

/** One tx: pin lines, upsert order, seal PII, basket 1 (RFC 08 row 36b-3). */
export function ingestOrderSnapshot(
  deps: IngestOrderSnapshotDeps,
  i: {
    order: OrderRecord;
    lines: OrderLineRecord[];
    pii: BuyerPii | null;
    connectionId: string;
    externalLocationId: string | null;
    correlationId: string | null;
  }
): Promise<{
  order: OrderRecord;
  lines: OrderLineRecord[];
  basket: BasketRecord;
  basketCreated: boolean;
  variantIds: string[];
}> {
  const { workspaceId, id: orderId } = i.order;
  return deps.tx(async () => {
    const lines = await pinOrderLineMappings(deps, {
      workspaceId,
      lines: i.lines,
    });
    const order = await deps.orders.upsert(i.order, lines);
    if (i.pii) await deps.pii.upsert(i.pii);
    const { basket, created } = await ingestOrderBaskets(deps.baskets, {
      workspaceId,
      orderId,
      connectionId: i.connectionId,
      externalLocationId: i.externalLocationId,
      correlationId: i.correlationId,
    });
    const ids = lines.map((l) =>
      l.mappingState === 'mapped' ? l.variantId : null
    );
    const variantIds = [...new Set(ids.filter((v): v is string => !!v))];
    return { order, lines, basket, basketCreated: created, variantIds };
  });
}
