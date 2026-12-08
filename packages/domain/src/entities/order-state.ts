/** US07 §3.1 order state machine (RFC 08 row 5; CoS 2026-12-08 09:42). */
export const ORDER_STATES = [
  'draft',
  'awaiting_payment',
  'ready',
  'processing',
  'ready_to_handover',
  'shipped',
  'delivered',
  'completed',
  'cancelled',
  'return_rts',
] as const;

export type OrderState = (typeof ORDER_STATES)[number];

/** §3.1 allowed exits. Return/RTS continues in US14, never back to US07. */
export const ORDER_STATE_TRANSITIONS: Readonly<
  Record<OrderState, readonly OrderState[]>
> = {
  draft: ['ready', 'awaiting_payment'],
  awaiting_payment: ['ready', 'cancelled'],
  ready: ['processing', 'cancelled'],
  processing: ['ready_to_handover', 'cancelled'],
  ready_to_handover: ['shipped', 'cancelled'],
  shipped: ['delivered', 'completed', 'return_rts'],
  delivered: ['completed', 'return_rts'],
  completed: ['return_rts'],
  cancelled: [],
  return_rts: [],
};

export const SHIPPED_OR_LATER_ORDER_STATES: readonly OrderState[] = [
  'shipped',
  'delivered',
  'completed',
  'return_rts',
];

/** COMPLETED, CANCELLED and RETURN_RTS (closed in US14) end US07 work. */
export const TERMINAL_ORDER_STATES: readonly OrderState[] = [
  'completed',
  'cancelled',
  'return_rts',
];

export function isShippedOrLater(state: OrderState | null): boolean {
  return state !== null && SHIPPED_OR_LATER_ORDER_STATES.includes(state);
}

export function isTerminalOrderState(state: OrderState | null): boolean {
  return state !== null && TERMINAL_ORDER_STATES.includes(state);
}

/** One-way shipped boundary: shipped units never return to pre-ship. */
export function regressesShipped(from: OrderState, to: OrderState): boolean {
  return isShippedOrLater(from) && !isShippedOrLater(to);
}

export function canTransitionOrder(from: OrderState, to: OrderState): boolean {
  return ORDER_STATE_TRANSITIONS[from].includes(to);
}

export type OrderTransitionPlan =
  | { outcome: 'unchanged' | 'rejected' }
  | { outcome: 'applied'; to: OrderState; fulfilledOutside: boolean };

/**
 * `from` null (stub / unmapped, no stored state): first intake lands anywhere.
 * SHIPPED/DELIVERED/COMPLETED skipping pre-ship steps is `fulfilledOutside`.
 */
export function planOrderTransition(
  from: OrderState | null,
  to: OrderState
): OrderTransitionPlan {
  if (from === to) return { outcome: 'unchanged' };
  if (from === null) {
    return { outcome: 'applied', to, fulfilledOutside: isShippedOrLater(to) };
  }
  if (canTransitionOrder(from, to)) {
    return { outcome: 'applied', to, fulfilledOutside: false };
  }
  const skipsFromPreShip =
    from !== 'draft' && from !== 'cancelled' && !isShippedOrLater(from);
  if (skipsFromPreShip && isShippedOrLater(to) && to !== 'return_rts') {
    return { outcome: 'applied', to, fulfilledOutside: true };
  }
  return { outcome: 'rejected' };
}
