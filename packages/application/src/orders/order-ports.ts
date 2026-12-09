import type { MarketplaceProvider } from '@tokoboss/domain';
import type { BasketLineRecord, BasketRecord } from './basket-types';
import type { OrderLineRecord, OrderRecord, OrderSource } from './order-types';

/** US07 order store ports (RFC 08 row 28a). Misses return null. */
type Scope = { workspaceId: string };

export interface OrderStore {
  find(input: Scope & { orderId: string }): Promise<OrderRecord | null>;
  findBySource(
    input: Scope & { source: OrderSource; sourceOrderId: string }
  ): Promise<OrderRecord | null>;
  listLines(input: Scope & { orderId: string }): Promise<OrderLineRecord[]>;
  /** Idempotent on (workspace, source, sourceOrderId). */
  upsert(order: OrderRecord, lines: OrderLineRecord[]): Promise<OrderRecord>;
  /** Throws on a stale `expectedVersion`. */
  update(
    input: Scope & {
      orderId: string;
      expectedVersion: number;
      patch: Partial<OrderRecord>;
    }
  ): Promise<OrderRecord>;
}

export interface BasketStore {
  listByOrder(input: Scope & { orderId: string }): Promise<BasketRecord[]>;
  listLines(input: Scope & { basketId: string }): Promise<BasketLineRecord[]>;
  /** Throws on a stale `expectedVersion`. */
  update(
    input: Scope & {
      basketId: string;
      expectedVersion: number;
      patch: Partial<BasketRecord>;
    }
  ): Promise<BasketRecord>;
}

/** Pinned variant for a (channel, shop, platform SKU) tuple, else null. */
export interface OrderMappingReader {
  resolve(
    input: Scope & {
      channel: MarketplaceProvider;
      shopExtId: string;
      platformSkuId: string;
    }
  ): Promise<{ variantId: string; skuCode: string; mappingId: string } | null>;
}

export type OrderTx = <T>(run: () => Promise<T>) => Promise<T>;
export type OrderClock = () => Date;
