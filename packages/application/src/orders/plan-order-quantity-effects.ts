import {
  outstandingQty,
  planReservation,
  releaseOnReduction,
  type OrderLineQuantities,
} from '@tokoboss/domain';

/** One line's quantity change from a newer snapshot (RFC 08 row 35a). */
export interface OrderLineQuantityChange {
  orderLineId: string;
  variantId: string;
  prev: OrderLineQuantities;
  next: OrderLineQuantities;
  /** Units reserved for this line before the change. */
  reservedQty: number;
  /** Set on a SKU change: release all on `variantId`, reserve on this one. */
  newVariantId?: string;
  /** Free units (on-hand − all reserved) of the variant to reserve on. */
  availableQty: number;
}

export interface PlannedQuantityEffect {
  orderLineId: string;
  variantId: string;
  effect: 'release' | 'reserve';
  qty: number;
}

/** Releases come first, then reserves; shortage is the uncovered need. */
export interface OrderQuantityEffectPlan {
  effects: PlannedQuantityEffect[];
  shortageQty: number;
}

/** Pure planner, no I/O; null on invalid quantities or shipped regression. */
export function planOrderQuantityEffects(
  c: OrderLineQuantityChange
): OrderQuantityEffectPlan | null {
  const swap = c.newVariantId !== undefined && c.newVariantId !== c.variantId;
  const shippedNow = c.next.shippedQty - c.prev.shippedQty;
  const reduced = releaseOnReduction(c.prev, c.next, c.reservedQty);
  if (reduced === null || c.reservedQty < 0) return null;
  const release = swap ? c.reservedQty - shippedNow : reduced;
  const kept = swap ? 0 : c.reservedQty - shippedNow - release;
  const need = Math.max(0, outstandingQty(c.next) - Math.max(0, kept));
  const plan = planReservation(c.availableQty, need);
  if (!plan) return null;
  const at = (variantId: string, effect: 'release' | 'reserve', qty: number) =>
    qty > 0 ? [{ orderLineId: c.orderLineId, variantId, effect, qty }] : [];
  return {
    effects: [
      ...at(c.variantId, 'release', Math.max(0, release)),
      ...at(c.newVariantId ?? c.variantId, 'reserve', plan.reserveQty),
    ],
    shortageQty: plan.shortageQty,
  };
}
