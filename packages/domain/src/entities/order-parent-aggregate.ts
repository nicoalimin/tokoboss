import { isValidLineQuantities } from './order-line-quantities';
import type { OrderLineQuantities } from './order-line-quantities';
import { isShippedOrLater } from './order-state';
import type { OrderState } from './order-state';

/** A basket's package milestone and the units it shipped (RFC 08 7b). */
export interface BasketMilestone {
  state: OrderState | null;
  shippedQty: number;
}

/** Keys only; UI rows own the Bahasa copy (Dikirim/Selesai sebagian). */
export type ParentProgress = 'partially_shipped' | 'partially_completed';

export interface ParentOrderAggregate {
  /** Set only when every non-cancelled unit reached it; else keep state. */
  milestone: Extract<
    OrderState,
    'shipped' | 'delivered' | 'completed' | 'cancelled' | 'return_rts'
  > | null;
  progress: ParentProgress | null;
  partialCancel: boolean;
  returnOverlay: boolean;
}

/** US07 §3.1 parent aggregate; null on invalid or regressed quantities. */
export function aggregateParentOrder(
  lines: readonly OrderLineQuantities[],
  baskets: readonly BasketMilestone[]
): ParentOrderAggregate | null {
  const sum = <T>(xs: readonly T[], pick: (x: T) => number): number =>
    xs.reduce((total, x) => total + pick(x), 0);
  const at = (...states: OrderState[]): number =>
    sum(baskets, (b) =>
      b.state && states.includes(b.state) ? b.shippedQty : 0
    );
  const live = sum(lines, (l) => l.orderedQty - l.cancelledQty);
  const shipped = sum(lines, (l) => l.shippedQty);
  const badBasket = (b: BasketMilestone): boolean =>
    !Number.isInteger(b.shippedQty) ||
    b.shippedQty < 0 ||
    (b.shippedQty > 0 && !isShippedOrLater(b.state));
  if (lines.length === 0 || !lines.every(isValidLineQuantities)) return null;
  if (baskets.some(badBasket) || sum(baskets, (b) => b.shippedQty) > shipped)
    return null;
  const completed = at('completed');
  const delivered = at('delivered', 'completed');
  const returned = at('return_rts');
  let milestone: ParentOrderAggregate['milestone'] = null;
  if (live === 0) milestone = 'cancelled';
  else if (returned === live) milestone = 'return_rts';
  else if (completed === live) milestone = 'completed';
  else if (delivered === live) milestone = 'delivered';
  else if (shipped === live) milestone = 'shipped';
  let progress: ParentProgress | null = null;
  if (shipped > 0 && shipped < live) progress = 'partially_shipped';
  else if (completed > 0 && completed < live) progress = 'partially_completed';
  const partialCancel = live > 0 && sum(lines, (l) => l.cancelledQty) > 0;
  return { milestone, progress, partialCancel, returnOverlay: returned > 0 };
}
