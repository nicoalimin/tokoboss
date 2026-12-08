import {
  canReachReadyToHandover,
  checkBasketStep,
  handoverBlockers,
  isDispatchSignal,
  nextBasketStep,
  type BasketReadiness,
  type BasketStepRecord,
  type HandoverSignal,
  type RequiredChecks,
} from '@tokoboss/domain';
import { describe, expect, it } from 'vitest';

/**
 * US07 basket checks and handover readiness (UTA-43 / RFC 08 row 20, domain
 * rows 9a/9b). The domain package has no test runner, so they are covered here.
 */
const ALL: RequiredChecks = {
  photo_before_pack: true,
  teammate_approval: true,
  photo_after_pack: true,
  final_thumbs_up: true,
  pickup: true,
};
const NONE: RequiredChecks = {
  photo_before_pack: false,
  teammate_approval: false,
  photo_after_pack: false,
  final_thumbs_up: false,
  pickup: false,
};
const rec = (step: BasketStepRecord['step'], actorId: string) => ({
  step,
  actorId,
});

describe('basket checks and handover readiness', () => {
  it('locks every step until the label has succeeded', () => {
    expect(nextBasketStep(ALL, [])).toBe('label');
    for (const step of [
      'photo_before_pack',
      'teammate_approval',
      'pack',
    ] as const) {
      expect(checkBasketStep('processing', ALL, [], rec(step, 'a'))).toBe(
        'label_required'
      );
    }
    expect(checkBasketStep('processing', ALL, [], rec('label', 'a'))).toBe(
      'ok'
    );
    // Once the label is recorded the next step in order opens up.
    const done = [rec('label', 'a')];
    expect(nextBasketStep(ALL, done)).toBe('photo_before_pack');
    expect(
      checkBasketStep('processing', ALL, done, rec('photo_before_pack', 'a'))
    ).toBe('ok');
    expect(checkBasketStep('processing', ALL, done, rec('pack', 'a'))).toBe(
      'out_of_order'
    );
    expect(checkBasketStep('processing', ALL, done, rec('label', 'a'))).toBe(
      'already_done'
    );
    // Switched-off checks are not required; label and pack always are.
    expect(
      checkBasketStep('processing', NONE, done, rec('photo_after_pack', 'a'))
    ).toBe('not_required');
    expect(checkBasketStep('processing', NONE, done, rec('pack', 'a'))).toBe(
      'ok'
    );
    expect(checkBasketStep('ready', NONE, [], rec('label', 'a'))).toBe(
      'wrong_state'
    );
  });

  it('rejects self-approval but lets another teammate approve', () => {
    const early = [rec('label', 'ana'), rec('photo_before_pack', 'ana')];
    expect(
      checkBasketStep('processing', ALL, early, rec('teammate_approval', 'ana'))
    ).toBe('same_person');
    expect(
      checkBasketStep('processing', ALL, early, rec('teammate_approval', 'bo'))
    ).toBe('ok');
    const late = [
      ...early,
      rec('teammate_approval', 'bo'),
      rec('pack', 'ana'),
      rec('photo_after_pack', 'ana'),
    ];
    expect(
      checkBasketStep('processing', ALL, late, rec('final_thumbs_up', 'ana'))
    ).toBe('same_person');
    // The earlier approver did none of the work, so they may approve again.
    expect(
      checkBasketStep('processing', ALL, late, rec('final_thumbs_up', 'bo'))
    ).toBe('ok');
  });

  it('blocks READY_TO_HANDOVER on shortage and never dispatches on pickup', () => {
    const ready: BasketReadiness = {
      state: 'processing',
      warehouseId: 'wh-1',
      lines: [{ mapped: true, shortageQty: 0 }],
      checks: NONE,
      done: [rec('label', 'ana'), rec('pack', 'ana')],
    };
    expect(handoverBlockers(ready)).toEqual([]);
    expect(canReachReadyToHandover(ready)).toBe(true);
    const short = { ...ready, lines: [{ mapped: true, shortageQty: 1 }] };
    expect(handoverBlockers(short)).toEqual(['shortage']);
    expect(canReachReadyToHandover(short)).toBe(false);
    const pending = { ...short, done: [rec('label', 'ana')] };
    expect(handoverBlockers(pending)).toEqual(['shortage', 'checks_pending']);
    // Pickup may still be recorded after READY_TO_HANDOVER, other steps may not.
    const pickupDone = [rec('label', 'a'), rec('pack', 'a')];
    const pickupChecks = { ...NONE, pickup: true };
    expect(
      checkBasketStep(
        'ready_to_handover',
        pickupChecks,
        pickupDone,
        rec('pickup', 'a')
      )
    ).toBe('ok');
    expect(
      checkBasketStep(
        'ready_to_handover',
        NONE,
        [rec('label', 'a')],
        rec('pack', 'a')
      )
    ).toBe('wrong_state');
    // D2: arranging pickup (or a label / ship request) is not a dispatch.
    const signals: HandoverSignal[] = [
      'label_created',
      'ship_request_ok',
      'pickup_arranged',
    ];
    expect(signals.some(isDispatchSignal)).toBe(false);
    expect(isDispatchSignal('provider_picked_up')).toBe(true);
    expect(isDispatchSignal('handover_validated')).toBe(true);
  });
});
