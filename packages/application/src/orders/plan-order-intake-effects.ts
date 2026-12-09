import type { OrderLineRecord } from './order-types';
import {
  planOrderQuantityEffects,
  type PlannedQuantityEffect,
} from './plan-order-quantity-effects';

/** First-intake reserve plan over the mapped lines (RFC 08 row 36b-2). */
export function planOrderIntakeEffects(input: {
  lines: OrderLineRecord[];
  /** Free units (on-hand − all reserved) per variant id before this order. */
  availableByVariant: ReadonlyMap<string, number>;
}): { effects: PlannedQuantityEffect[]; shortageQty: number } | null {
  const free = new Map(input.availableByVariant);
  const effects: PlannedQuantityEffect[] = [];
  let shortageQty = 0;
  for (const l of input.lines) {
    if (l.mappingState !== 'mapped' || !l.variantId) continue;
    const { orderedQty, cancelledQty, shippedQty } = l;
    const plan = planOrderQuantityEffects({
      orderLineId: l.id,
      variantId: l.variantId,
      prev: { orderedQty, cancelledQty: 0, shippedQty: 0 },
      next: { orderedQty, cancelledQty, shippedQty },
      reservedQty: 0,
      availableQty: free.get(l.variantId) ?? 0,
    });
    if (!plan) return null;
    for (const e of plan.effects) {
      free.set(e.variantId, (free.get(e.variantId) ?? 0) - e.qty);
    }
    effects.push(...plan.effects);
    shortageQty += plan.shortageQty;
  }
  return { effects, shortageQty };
}
