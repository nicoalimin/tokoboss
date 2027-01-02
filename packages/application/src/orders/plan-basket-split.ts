import type { BasketLineRecord, BasketRecord } from './basket-types';
import { orderError } from './order-errors';

export interface BasketSplitMove {
  line: BasketLineRecord;
  /** Units, reserved units and shortage units moved to the new basket. */
  qty: number;
  reservedQty: number;
  shortageQty: number;
}

/** RFC 08 row 44b1: pure split plan; reserved moves first, then shortage. */
export function planBasketSplit(
  lines: readonly BasketLineRecord[],
  request: readonly { lineId: string; qty: number }[]
): BasketSplitMove[] {
  const bad = () => orderError('ORDER_VALIDATION', 'Jumlah split tidak valid.');
  const want = new Map(request.map((l) => [l.lineId, l.qty]));
  if (want.size !== request.length) throw bad();
  let kept = 0;
  const moves: BasketSplitMove[] = [];
  for (const line of lines) {
    const open = line.qty - line.shippedQty - line.cancelledQty;
    const qty = want.get(line.id) ?? 0;
    want.delete(line.id);
    if (!Number.isInteger(qty) || qty < 0 || qty > open) throw bad();
    kept += open - qty;
    const reservedQty = Math.min(line.reservedQty, qty);
    const shortageQty = Math.min(line.shortageQty, qty - reservedQty);
    if (qty > 0) moves.push({ line, qty, reservedQty, shortageQty });
  }
  if (want.size || kept === 0 || moves.length === 0) throw bad();
  return moves;
}

/** Remaining source line and the new basket's line for one move. */
export function splitLineRecords(
  m: BasketSplitMove,
  target: { id: string; basketId: string; now: Date }
): [BasketLineRecord, BasketLineRecord] {
  const { line, qty, reservedQty, shortageQty } = m;
  const { now, ...ids } = target;
  return [
    {
      ...line,
      qty: line.qty - qty,
      reservedQty: line.reservedQty - reservedQty,
      shortageQty: line.shortageQty - shortageQty,
      updatedAt: now,
    },
    {
      ...line,
      ...ids,
      qty,
      reservedQty,
      shortageQty,
      cancelledQty: 0,
      version: 1,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

/** Both baskets repeat their checks: label, AWB and pickup are cleared. */
export function invalidatedBasketPatch(b: BasketRecord, now: Date) {
  return {
    state: b.state === 'ready_to_handover' ? 'processing' : b.state,
    labelStatus: null,
    awbNo: null,
    pickupStatus: null,
    updatedAt: now,
  } as const;
}
