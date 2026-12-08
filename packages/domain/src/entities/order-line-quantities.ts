/** US07 §3.3.6: cancelled + shipped + outstanding = ordered (RFC 08 7a). */
export interface OrderLineQuantities {
  orderedQty: number;
  cancelledQty: number;
  shippedQty: number;
}

/** A basket's disjoint share of a line; no unit counts in two baskets. */
export interface BasketLineQuantities extends Pick<
  OrderLineQuantities,
  'cancelledQty' | 'shippedQty'
> {
  qty: number;
  reservedQty: number;
  shortageQty: number;
}

const isQty = (n: number): boolean => Number.isInteger(n) && n >= 0;

export function outstandingQty(line: OrderLineQuantities): number {
  return line.orderedQty - line.cancelledQty - line.shippedQty;
}

export function isValidLineQuantities(line: OrderLineQuantities): boolean {
  const parts = [line.orderedQty, line.cancelledQty, line.shippedQty];
  return parts.every(isQty) && outstandingQty(line) >= 0;
}

/** Reserved ⊆ outstanding: never an additional quantity (0027 CHECK). */
export function isValidBasketLine(b: BasketLineQuantities): boolean {
  const parts = [b.qty, b.reservedQty, b.shortageQty, b.shippedQty];
  if (![...parts, b.cancelledQty].every(isQty)) return false;
  return b.reservedQty + b.shortageQty <= b.qty - b.shippedQty - b.cancelledQty;
}

export function areBasketsDisjoint(
  line: OrderLineQuantities,
  baskets: readonly BasketLineQuantities[]
): boolean {
  const sum = (pick: (b: BasketLineQuantities) => number): number =>
    baskets.reduce((total, b) => total + pick(b), 0);
  if (!isValidLineQuantities(line) || !baskets.every(isValidBasketLine))
    return false;
  return (
    sum((b) => b.shippedQty) <= line.shippedQty &&
    sum((b) => b.cancelledQty) <= line.cancelledQty &&
    sum((b) => b.qty - b.shippedQty - b.cancelledQty) <= outstandingQty(line)
  );
}

/** Release = still-reserved unshipped delta only; null if shipped regresses. */
export function releaseOnReduction(
  prev: OrderLineQuantities,
  next: OrderLineQuantities,
  reservedQty: number
): number | null {
  const shippedNow = next.shippedQty - prev.shippedQty;
  if (shippedNow < 0 || !isValidLineQuantities(next)) return null;
  return Math.max(0, reservedQty - shippedNow - outstandingQty(next));
}
