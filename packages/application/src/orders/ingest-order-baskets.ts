import type { BasketEventRecord, BasketRecord } from './basket-types';
import type { BasketStore } from './order-ports';

type NewBasket = Pick<
  BasketRecord,
  'workspaceId' | 'orderId' | 'basketNo' | 'warehouseId' | 'state'
>;
type NewEvent = Pick<
  BasketEventRecord,
  'workspaceId' | 'basketId' | 'action' | 'result' | 'correlationId'
>;

export interface IngestOrderBasketsDeps {
  /** `insert` and `appendEvent` fill ids, defaults and timestamps. */
  baskets: Pick<BasketStore, 'listByOrder'> & {
    insert(basket: NewBasket): Promise<BasketRecord>;
    appendEvent(event: NewEvent): Promise<void>;
  };
  /** Linked warehouse of the provider location, else null. */
  warehouseFor(
    connectionId: string,
    location: string | null
  ): Promise<string | null>;
}

/** Basket 1 on first READY + timeline event (RFC 08 row 36a). No stock. */
export async function ingestOrderBaskets(
  deps: IngestOrderBasketsDeps,
  i: {
    workspaceId: string;
    orderId: string;
    connectionId: string;
    externalLocationId: string | null;
    correlationId: string | null;
  }
): Promise<{ basket: BasketRecord; created: boolean }> {
  const { workspaceId, orderId, correlationId } = i;
  const [first] = await deps.baskets.listByOrder({ workspaceId, orderId });
  if (first) return { basket: first, created: false };
  const warehouseId = await deps.warehouseFor(
    i.connectionId,
    i.externalLocationId
  );
  const basket = await deps.baskets.insert({
    workspaceId,
    orderId,
    warehouseId,
    basketNo: 1,
    state: 'ready',
  });
  await deps.baskets.appendEvent({
    workspaceId,
    basketId: basket.id,
    correlationId,
    action: 'basket_created',
    result: warehouseId ? 'allocated' : 'needs_allocation',
  });
  return { basket, created: true };
}
