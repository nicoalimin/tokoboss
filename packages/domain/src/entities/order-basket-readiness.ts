import { nextBasketStep } from './order-basket-checks';
import type { BasketStepRecord, RequiredChecks } from './order-basket-checks';
import type { OrderState } from './order-state';

/** Why a basket cannot enter READY_TO_HANDOVER (RFC 08 row 9b). */
export type HandoverBlocker =
  | 'wrong_state'
  | 'missing_warehouse'
  | 'empty_basket'
  | 'unmapped_line'
  | 'shortage'
  | 'checks_pending';

/** A basket line: order line mapping_state === 'mapped', unreserved gap. */
export interface ReadinessLine {
  mapped: boolean;
  shortageQty: number;
}

export interface BasketReadiness {
  state: OrderState;
  warehouseId: string | null;
  lines: readonly ReadinessLine[];
  checks: RequiredChecks;
  done: readonly BasketStepRecord[];
}

/** Every blocker, fixed order; none means PROCESSING → READY_TO_HANDOVER. */
export function handoverBlockers(b: BasketReadiness): HandoverBlocker[] {
  const out: HandoverBlocker[] = [];
  if (b.state !== 'processing') out.push('wrong_state');
  if (b.warehouseId === null) out.push('missing_warehouse');
  if (b.lines.length === 0) out.push('empty_basket');
  if (b.lines.some((l) => !l.mapped)) out.push('unmapped_line');
  if (b.lines.some((l) => l.shortageQty !== 0)) out.push('shortage');
  if (nextBasketStep(b.checks, b.done) !== null) out.push('checks_pending');
  return out;
}

export function canReachReadyToHandover(b: BasketReadiness): boolean {
  return handoverBlockers(b).length === 0;
}

/** D2 signals; label/AWB, ship request and pickup arranged never dispatch. */
export type HandoverSignal =
  | 'label_created'
  | 'ship_request_ok'
  | 'pickup_arranged'
  | 'provider_picked_up'
  | 'handover_validated';

/** Only physical handover dispatches (→ SHIPPED); the rest keep the state. */
export function isDispatchSignal(signal: HandoverSignal): boolean {
  return signal === 'provider_picked_up' || signal === 'handover_validated';
}
