/** US07 stock effect record (RFC 08 row 27b, split 27c): drizzle 0028. */
export type StockEffectType =
  'reserve' | 'release' | 'dispatch' | 'shortfall_open' | 'shortfall_post';

/** One append-only order_stock_effects row (idempotent per workspace). */
export interface StockEffectRecord {
  id: string;
  workspaceId: string;
  createdAt: Date;
  orderId: string;
  orderLineId: string;
  basketId: string | null;
  variantId: string;
  warehouseId: string;
  effectType: StockEffectType;
  qty: number;
  idempotencyKey: string;
  ledgerEntryId: string | null;
  actorId: string | null;
  correlationId: string | null;
}
