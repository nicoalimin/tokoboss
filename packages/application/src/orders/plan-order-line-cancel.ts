import * as D from '@tokoboss/domain';
import type { BasketLineRecord, BasketRecord } from './basket-types';
import { orderError, orderVersionConflict } from './order-errors';
import type { OrderLineRecord } from './order-types';

export interface CancelBasketData {
  basket: BasketRecord;
  lines: BasketLineRecord[];
}

const postShip = (b: BasketRecord, l: BasketLineRecord) =>
  D.isShippedOrLater(b.state) ||
  b.handoverAt !== null ||
  b.handoverBy !== null ||
  b.postingState !== 'none' ||
  l.unpostedQty > 0;

/** RFC 08 row 45a: unshipped units cancel first; shipped units are returns. */
export function planOrderLineCancel(
  original: readonly OrderLineRecord[],
  all: readonly CancelBasketData[],
  request: readonly { lineId: string; qty: number }[],
  now: Date
) {
  const bad = () =>
    orderError('ORDER_VALIDATION', 'Jumlah pembatalan tidak valid.');
  if (!Array.isArray(request) || request.length === 0) throw bad();
  const baskets = [...all].sort(
    (a, b) => a.basket.basketNo - b.basket.basketNo
  );
  const changes: {
    basket: BasketRecord;
    line: BasketLineRecord;
    next: BasketLineRecord;
    releaseQty: number;
    variantId: string | null;
  }[] = [];
  const discrepancies: { orderLineId: string; qty: number }[] = [];
  const seen = new Set<string>();
  const want = new Map<string, number>();
  for (const r of request) {
    const ol = original.find((l) => l.id === r?.lineId);
    if (!ol || seen.has(ol.id) || !Number.isInteger(r.qty) || r.qty <= 0)
      throw bad();
    seen.add(ol.id);
    let left = r.qty;
    let shipped = 0;
    for (const { basket, lines } of baskets)
      for (const line of lines.filter((l) => l.orderLineId === ol.id)) {
        if (!D.isValidBasketLine(line)) throw orderVersionConflict();
        const open = line.qty - line.shippedQty - line.cancelledQty;
        const post = postShip(basket, line);
        shipped += line.shippedQty + (post ? open : 0);
        const n = post ? 0 : Math.min(left, open);
        if (!n) continue;
        left -= n;
        const cancelledQty = line.cancelledQty + n;
        const q = { orderedQty: line.qty, shippedQty: line.shippedQty };
        const releaseQty = D.releaseOnReduction(
          { ...q, cancelledQty: line.cancelledQty },
          { ...q, cancelledQty },
          line.reservedQty
        );
        const variantId =
          ol.mappingState === 'mapped' && ol.variantId ? ol.variantId : null;
        if (
          releaseQty === null ||
          (line.reservedQty > 0 && (!variantId || !basket.warehouseId))
        )
          throw orderVersionConflict();
        const reservedQty = line.reservedQty - releaseQty;
        const shortageQty = Math.min(line.shortageQty, open - n - reservedQty);
        const next = { ...line, cancelledQty, reservedQty, shortageQty };
        changes.push({
          basket,
          line,
          next: { ...next, updatedAt: now },
          releaseQty,
          variantId,
        });
      }
    if (left > shipped) throw bad();
    if (left) discrepancies.push({ orderLineId: ol.id, qty: left });
    if (r.qty - left > D.outstandingQty(ol)) throw orderVersionConflict();
    want.set(ol.id, r.qty - left);
  }
  const orderLines = original.map((l) => {
    const n = want.get(l.id) ?? 0;
    return n ? { ...l, cancelledQty: l.cancelledQty + n, updatedAt: now } : l;
  });
  return { changes, discrepancies, orderLines };
}
