import type { OrderState } from './order-state';

/** US07 label-first basket steps in order (RFC 08 row 9a). */
export const BASKET_STEPS = [
  'label',
  'photo_before_pack',
  'teammate_approval',
  'pack',
  'photo_after_pack',
  'final_thumbs_up',
  'pickup',
] as const;

export type BasketStep = (typeof BASKET_STEPS)[number];

/** Per-basket configurable checks; label and pack are always required. */
export type BasketCheck = Exclude<BasketStep, 'label' | 'pack'>;
export type RequiredChecks = Readonly<Record<BasketCheck, boolean>>;

/** A succeeded step; failed uploads or provider calls are not records. */
export interface BasketStepRecord {
  step: BasketStep;
  actorId: string;
}

export type BasketStepVerdict =
  | 'ok'
  | 'wrong_state'
  | 'label_required'
  | 'not_required'
  | 'already_done'
  | 'out_of_order'
  | 'same_person';

const APPROVALS: BasketStep[] = ['teammate_approval', 'final_thumbs_up'];

export function requiredBasketSteps(checks: RequiredChecks): BasketStep[] {
  return BASKET_STEPS.filter(
    (s) => s === 'label' || s === 'pack' || checks[s] === true
  );
}

export function nextBasketStep(
  checks: RequiredChecks,
  done: readonly BasketStepRecord[]
): BasketStep | null {
  const required = requiredBasketSteps(checks);
  return required.find((s) => !done.some((r) => r.step === s)) ?? null;
}

/** Strict order, label first; approver never approves their own work. */
export function checkBasketStep(
  state: OrderState,
  checks: RequiredChecks,
  done: readonly BasketStepRecord[],
  next: BasketStepRecord
): BasketStepVerdict {
  const pickupLate = next.step === 'pickup' && state === 'ready_to_handover';
  if (state !== 'processing' && !pickupLate) return 'wrong_state';
  if (!requiredBasketSteps(checks).includes(next.step)) return 'not_required';
  if (done.some((r) => r.step === next.step)) return 'already_done';
  const expected = nextBasketStep(checks, done);
  if (expected !== next.step) {
    return expected === 'label' ? 'label_required' : 'out_of_order';
  }
  if (!APPROVALS.includes(next.step)) return 'ok';
  const workers = done.filter((r) => !APPROVALS.includes(r.step));
  return workers.some((r) => r.actorId === next.actorId) ? 'same_person' : 'ok';
}
