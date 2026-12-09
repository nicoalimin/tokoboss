import { planOrderTransition, type OrderState } from '@tokoboss/domain';
import {
  planOrderQuantityEffects,
  type OrderLineQuantityChange,
  type PlannedQuantityEffect,
} from './plan-order-quantity-effects';

export interface OrderTransitionChange {
  currentState: OrderState | null;
  incomingState: OrderState;
  storedRevision: number | null;
  incomingRevision: number | null;
  storedEventAt: Date | null;
  incomingEventAt: Date | null;
  lines: OrderLineQuantityChange[];
}

type AttentionReason = 'illegal_transition' | 'ambiguous_quantities';

export type OrderTransitionDecision =
  | { kind: 'stale' }
  | { kind: 'attention'; reason: AttentionReason; requestRefresh: true }
  | {
      kind: 'apply';
      to: OrderState;
      fulfilledOutside: boolean;
      effects: PlannedQuantityEffect[];
      shortageQty: number;
    };

/** Pure planner (RFC 08 row 35b): no I/O; releases precede reserves. */
export function planOrderTransitionChange(
  c: OrderTransitionChange
): OrderTransitionDecision {
  const [a, b] =
    c.storedRevision !== null && c.incomingRevision !== null
      ? [c.incomingRevision, c.storedRevision]
      : [c.incomingEventAt?.getTime(), c.storedEventAt?.getTime()];
  if (a !== undefined && b !== undefined && a < b) return { kind: 'stale' };
  const move = planOrderTransition(c.currentState, c.incomingState);
  const plans = c.lines.map(planOrderQuantityEffects);
  const reason: AttentionReason | null =
    move.outcome === 'rejected'
      ? 'illegal_transition'
      : plans.includes(null)
        ? 'ambiguous_quantities'
        : null;
  if (reason) return { kind: 'attention', reason, requestRefresh: true };
  const all = plans.flatMap((p) => p?.effects ?? []);
  return {
    kind: 'apply',
    to: c.incomingState,
    fulfilledOutside: move.outcome === 'applied' && move.fulfilledOutside,
    effects: [
      ...all.filter((e) => e.effect === 'release'),
      ...all.filter((e) => e.effect === 'reserve'),
    ],
    shortageQty: plans.reduce((n, p) => n + (p?.shortageQty ?? 0), 0),
  };
}
