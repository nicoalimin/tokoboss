import type { OrderLineRecord } from './order-types';
import type { OrderLineQuantityChange } from './plan-order-quantity-effects';

const qty = (l: OrderLineRecord) => ({
  cancelledQty: l.cancelledQty,
  shippedQty: l.shippedQty,
});

/** Pure: pinned snapshot lines + stored lines → upsert lines and quantity changes (RFC 08 row 40b). */
export function mergeOrderSnapshotLines(i: {
  pinned: OrderLineRecord[];
  existingLines: OrderLineRecord[];
  /** Reserved units per existing line id; free units per variant id. */
  reservedByLine: ReadonlyMap<string, number>;
  availableByVariant: ReadonlyMap<string, number>;
}): { lines: OrderLineRecord[]; changes: OrderLineQuantityChange[] } {
  const old = new Map(i.existingLines.map((l) => [l.sourceLineId, l]));
  const changes: OrderLineQuantityChange[] = [];
  // Existing lines keep their id, shipped and cancelled quantities.
  const lines = i.pinned.map((n) => {
    const o = old.get(n.sourceLineId);
    const l = o ? { ...n, id: o.id, ...qty(o) } : n;
    const variantId = o?.variantId ?? l.variantId;
    if (variantId) {
      changes.push({
        orderLineId: l.id,
        variantId,
        prev: { orderedQty: o?.orderedQty ?? l.orderedQty, ...qty(l) },
        next: { orderedQty: l.orderedQty, ...qty(l) },
        reservedQty: i.reservedByLine.get(l.id) ?? 0,
        newVariantId: l.variantId ?? undefined,
        availableQty: i.availableByVariant.get(l.variantId ?? variantId) ?? 0,
      });
    }
    return l;
  });
  return { lines, changes };
}
