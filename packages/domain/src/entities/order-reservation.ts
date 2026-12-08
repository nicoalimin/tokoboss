/** D4 stock plans (RFC 08 row 8); pure, never writes negative stock. */
export interface ReservationPlan {
  reserveQty: number;
  shortageQty: number;
}

/** First-come key: provider event time, tie-break source order id. */
export interface FirstComeKey {
  sourceEventAt: Date;
  sourceOrderId: string;
}

export interface DispatchInput {
  shipQty: number;
  /** This basket's reserved units for the shipped lines. */
  reservedQty: number;
  /** Warehouse on-hand − all reserved (may be negative after a count). */
  availableQty: number;
  /** Explicit Manager/Admin negative exception (row 46); never automatic. */
  negativeException?: boolean;
}

export interface DispatchPlan {
  deductQty: number;
  releaseReservedQty: number;
  unpostedQty: number;
}

const isQty = (n: number): boolean => Number.isInteger(n) && n >= 0;

/** reserve = min(available, need); the rest is shortage. Null if invalid. */
export function planReservation(
  availableQty: number,
  needQty: number
): ReservationPlan | null {
  if (!isQty(needQty) || !Number.isInteger(availableQty)) return null;
  const reserveQty = Math.min(Math.max(0, availableQty), needQty);
  return { reserveQty, shortageQty: needQty - reserveQty };
}

/** Sort ascending: earliest event first, then source order id (code units). */
export function compareFirstCome(a: FirstComeKey, b: FirstComeKey): number {
  const dt = a.sourceEventAt.getTime() - b.sourceEventAt.getTime();
  if (dt !== 0) return dt;
  if (a.sourceOrderId === b.sourceOrderId) return 0;
  return a.sourceOrderId < b.sourceOrderId ? -1 : 1;
}

/**
 * Deduct up to reserved + available; uncovered units → unposted shortfall.
 * Null if quantities are invalid.
 */
export function planDispatch(input: DispatchInput): DispatchPlan | null {
  const { shipQty, reservedQty, availableQty } = input;
  if (!isQty(shipQty) || !isQty(reservedQty)) return null;
  if (!Number.isInteger(availableQty)) return null;
  const releaseReservedQty = Math.min(reservedQty, shipQty);
  const covered = input.negativeException
    ? shipQty
    : Math.max(0, Math.min(shipQty, reservedQty + availableQty));
  return {
    deductQty: covered,
    releaseReservedQty,
    unpostedQty: shipQty - covered,
  };
}
