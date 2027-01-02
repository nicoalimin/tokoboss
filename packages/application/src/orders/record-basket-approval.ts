import * as D from '@tokoboss/domain';
import type { BasketRecord } from './basket-types';
import { basketStepReadiness } from './basket-step-readiness';
import * as T from './basket-step-types';
import * as err from './order-errors';

export type RecordBasketApprovalInput = Pick<
  T.RecordBasketStepInput,
  | 'workspaceId'
  | 'orderId'
  | 'basketId'
  | 'ctx'
  | 'expectedVersion'
  | 'correlationId'
> & {
  step: 'teammate_approval' | 'final_thumbs_up';
};

/** RFC 08 row 42b: record an approval by a distinct person; no stock. */
export function recordBasketApproval(
  deps: T.RecordBasketStepDeps,
  i: RecordBasketApprovalInput
): Promise<BasketRecord> {
  return deps.tx(async () => {
    if (i.step !== 'teammate_approval' && i.step !== 'final_thumbs_up')
      throw err.orderError(
        'ORDER_VALIDATION',
        'Langkah persetujuan tidak dikenal.'
      );
    const { order, basket: b, done } = await T.basketStepAccess(deps, i);
    const actorId = i.ctx.userId;
    if (typeof actorId !== 'string' || !actorId.trim())
      throw err.orderError('ORDER_VALIDATION', 'Penyetuju tidak dikenal.');
    const checks = b.requiredChecks as D.RequiredChecks;
    const record: D.BasketStepRecord = { step: i.step, actorId };
    const state = b.state === 'ready' ? 'processing' : b.state!;
    const verdict = D.checkBasketStep(state, checks, done, record);
    if (verdict !== 'ok')
      throw err.orderError(
        verdict === 'wrong_state' || verdict === 'already_done'
          ? 'ORDER_TRANSITION_INVALID'
          : 'ORDER_CHECKS_INCOMPLETE',
        `Langkah basket ditolak: ${verdict}.`
      );
    const nextState = await basketStepReadiness(deps, b, checks, [
      ...done,
      record,
    ]);
    const saved = await deps.baskets.update({
      workspaceId: i.workspaceId,
      basketId: i.basketId,
      expectedVersion: i.expectedVersion,
      patch: { state: nextState, updatedAt: deps.now() },
    });
    await deps.baskets.appendEvent({
      workspaceId: i.workspaceId,
      basketId: i.basketId,
      action: record.step,
      result: nextState,
      actorId,
      rawStatus: order.rawStatus,
      sourceEventAt: order.sourceEventAt,
      evidenceUploadId: null,
      correlationId: i.correlationId,
    });
    return saved;
  });
}
