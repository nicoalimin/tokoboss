import type { MarketplaceProvider } from './marketplace-connection';

/** Values of `order_stock_effects.effect_type` (row 3, migration 0028). */
export type OrderStockEffectType =
  'reserve' | 'release' | 'dispatch' | 'shortfall_open' | 'shortfall_post';

export type OrderStockKeySource =
  | { provider: MarketplaceProvider; storeId: string; sourceOrderId: string }
  | { provider: 'manual'; orderId: string };

export interface OrderStockKeyInput {
  source: OrderStockKeySource;
  lineId: string;
  effect: OrderStockEffectType;
  /** 1-based basket number and per-basket-line counter for this effect. */
  basketNo: number;
  seq: number;
}

const isPos = (n: number): boolean => Number.isInteger(n) && n >= 1;

/**
 * D3 + D7 `ord:{provider}:{store}:{order}:{line}:{effect}:{basketNo}:{seq}`
 * (manual: `manual:{orderId}:{line}:…`); ids URI-encoded; workspace scope is
 * the UNIQUE index. Replays rebuild the same key. Dispatch only seq 1.
 */
export function buildOrderStockKey(k: OrderStockKeyInput): string | null {
  const { source: s, effect, basketNo, seq } = k;
  const manual = s.provider === 'manual';
  const src = manual ? [s.orderId] : [s.storeId, s.sourceOrderId];
  const ids = [...src, k.lineId];
  const ok =
    isPos(basketNo) && isPos(seq) && (effect !== 'dispatch' || seq === 1);
  if (!ok || !ids.every(Boolean)) return null;
  const head = manual ? 'manual' : `ord:${s.provider}`;
  const tail = ids.map((id) => encodeURIComponent(id)).join(':');
  return `${head}:${tail}:${effect}:${basketNo}:${seq}`;
}
