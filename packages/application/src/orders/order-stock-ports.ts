import type { BuyerPii } from './order-types';
import type { StockEffectRecord, StockEffectType } from './stock-effect-types';

/** US07 stock and PII ports (RFC 08 row 28b). Misses return null. */
type Scope = { workspaceId: string };

export type StockEffectInput = Scope & {
  orderId: string;
  orderLineId: string;
  basketId: string | null;
  variantId: string;
  warehouseId: string;
  effectType: StockEffectType;
  qty: number;
  idempotencyKey: string;
  actorId: string | null;
  correlationId: string | null;
};

/** Applies effects in one tx; a replayed key returns the prior record. */
export interface OrderStockWriter {
  /** reserve and release lock reserved + level rows; dispatch posts the ledger. */
  apply(input: StockEffectInput): Promise<StockEffectRecord>;
}

export interface OrderReservedReads {
  reservedQty(
    input: Scope & { variantId: string; warehouseId: string }
  ): Promise<number>;
}

export interface OrderPiiStore {
  /** Idempotent per order; the adapter seals the fields. */
  upsert(pii: BuyerPii): Promise<void>;
  read(input: Scope & { orderId: string }): Promise<BuyerPii | null>;
  /** Deletes at most `limit` expired rows; returns the count. */
  purgeExpired(input: Scope & { now: Date; limit: number }): Promise<number>;
}
