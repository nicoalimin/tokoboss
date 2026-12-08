import {
  ORDER_STATES,
  ORDER_STATE_TRANSITIONS,
  canTransitionOrder,
  isShippedOrLater,
  isTerminalOrderState,
  planOrderTransition,
  regressesShipped,
  type OrderState,
} from '@tokoboss/domain';
import { describe, expect, it } from 'vitest';

/**
 * US07 §3.1 order state machine (UTA-43 / RFC 08 row 17, domain row 5).
 * The domain package has no test runner, so order-state is covered here.
 */
const PRE_SHIP: readonly OrderState[] = [
  'draft',
  'awaiting_payment',
  'ready',
  'processing',
  'ready_to_handover',
];

describe('order state machine', () => {
  it('allows exactly the §3.1 exits and rejects every other transition', () => {
    let legal = 0;
    for (const from of ORDER_STATES) {
      for (const to of ORDER_STATES) {
        const allowed = ORDER_STATE_TRANSITIONS[from].includes(to);
        expect(canTransitionOrder(from, to)).toBe(allowed);
        if (allowed) legal += 1;
      }
    }
    expect(legal).toBe(16);
    expect(canTransitionOrder('draft', 'ready')).toBe(true);
    expect(canTransitionOrder('ready_to_handover', 'shipped')).toBe(true);
    expect(canTransitionOrder('draft', 'shipped')).toBe(false);
    expect(canTransitionOrder('cancelled', 'ready')).toBe(false);
    expect(ORDER_STATE_TRANSITIONS.return_rts).toEqual([]);
    expect(ORDER_STATES.filter((s) => isTerminalOrderState(s))).toEqual([
      'completed',
      'cancelled',
      'return_rts',
    ]);
    expect(isTerminalOrderState(null)).toBe(false);
    expect(planOrderTransition('ready', 'ready')).toEqual({
      outcome: 'unchanged',
    });
    expect(planOrderTransition('ready', 'processing')).toEqual({
      outcome: 'applied',
      to: 'processing',
      fulfilledOutside: false,
    });
    expect(planOrderTransition('cancelled', 'ready')).toEqual({
      outcome: 'rejected',
    });
  });

  it('never moves shipped quantity back to a pre-ship state', () => {
    const shipped = ORDER_STATES.filter((s) => isShippedOrLater(s));
    expect(shipped).toEqual([
      'shipped',
      'delivered',
      'completed',
      'return_rts',
    ]);
    expect(isShippedOrLater(null)).toBe(false);
    for (const from of shipped) {
      for (const to of PRE_SHIP) {
        expect(regressesShipped(from, to)).toBe(true);
        expect(canTransitionOrder(from, to)).toBe(false);
        expect(planOrderTransition(from, to)).toEqual({ outcome: 'rejected' });
      }
      expect(regressesShipped(from, 'cancelled')).toBe(true);
      expect(planOrderTransition(from, 'cancelled').outcome).toBe('rejected');
    }
    expect(regressesShipped('shipped', 'delivered')).toBe(false);
    expect(regressesShipped('processing', 'shipped')).toBe(false);
    expect(planOrderTransition('completed', 'delivered').outcome).toBe(
      'rejected'
    );
  });

  it('records a first-seen or skipped-to SHIPPED as fulfilled outside TokoBoss', () => {
    for (const to of ['shipped', 'delivered', 'completed'] as const) {
      expect(planOrderTransition(null, to)).toEqual({
        outcome: 'applied',
        to,
        fulfilledOutside: true,
      });
    }
    expect(planOrderTransition(null, 'ready')).toEqual({
      outcome: 'applied',
      to: 'ready',
      fulfilledOutside: false,
    });
    expect(planOrderTransition('ready', 'shipped')).toEqual({
      outcome: 'applied',
      to: 'shipped',
      fulfilledOutside: true,
    });
    expect(planOrderTransition('awaiting_payment', 'completed')).toEqual({
      outcome: 'applied',
      to: 'completed',
      fulfilledOutside: true,
    });
    expect(planOrderTransition('ready_to_handover', 'shipped')).toEqual({
      outcome: 'applied',
      to: 'shipped',
      fulfilledOutside: false,
    });
    expect(planOrderTransition('draft', 'shipped').outcome).toBe('rejected');
    expect(planOrderTransition('cancelled', 'shipped').outcome).toBe(
      'rejected'
    );
    expect(planOrderTransition('ready', 'return_rts').outcome).toBe('rejected');
  });
});
