import * as D from '@tokoboss/domain';
import type * as B from './basket-types';
import { basketStepReadiness } from './basket-step-readiness';
import * as T from './basket-step-types';
import * as err from './order-errors';

/** RFC 08 row 42a2: validate one basket step and plan its writes. */
export async function prepareBasketStep(
  deps: T.RecordBasketStepDeps,
  i: T.RecordBasketStepInput
): Promise<{
  patch: Partial<B.BasketRecord>;
  event: Omit<B.BasketEventRecord, 'id' | 'createdAt'>;
}> {
  if (!['label_manual', 'photo', 'pack', 'pickup_arranged'].includes(i.step))
    throw err.orderError('ORDER_VALIDATION', 'Langkah basket tidak dikenal.');
  const { order, basket: b, done } = await T.basketStepAccess(deps, i);
  const { workspaceId, basketId } = i;
  const bk = { workspaceId, basketId };
  const evidenceUploadId =
    i.step === 'photo' || i.step === 'label_manual'
      ? (i.uploadId ?? null)
      : null;
  const awbNo =
    i.step === 'label_manual' && typeof i.awbNo === 'string'
      ? i.awbNo.trim()
      : '';
  if (i.step === 'label_manual' && (!awbNo || awbNo.length > 64))
    throw err.orderError('ORDER_VALIDATION', 'Nomor resi (AWB) tidak valid.');
  let checks = b.requiredChecks as D.RequiredChecks;
  const state = b.state === 'ready' ? 'processing' : b.state!;
  if (
    i.step === 'pickup_arranged' &&
    checks.pickup !== true &&
    state === 'ready_to_handover'
  )
    checks = { ...checks, pickup: true };
  const photo: D.BasketStep =
    checks.photo_after_pack === true &&
    (checks.photo_before_pack !== true ||
      done.some((d) => d.step === 'photo_before_pack'))
      ? 'photo_after_pack'
      : 'photo_before_pack';
  const steps = {
    label_manual: 'label',
    photo,
    pack: 'pack',
    pickup_arranged: 'pickup',
  } as const;
  const record = { step: steps[i.step], actorId: i.ctx.userId };
  const verdict = D.checkBasketStep(state, checks, done, record);
  if (verdict !== 'ok')
    throw err.orderError(
      verdict === 'wrong_state' || verdict === 'already_done'
        ? 'ORDER_TRANSITION_INVALID'
        : 'ORDER_CHECKS_INCOMPLETE',
      `Langkah basket ditolak: ${verdict}.`
    );
  if (
    (i.step === 'photo' || evidenceUploadId !== null) &&
    (typeof evidenceUploadId !== 'string' ||
      !evidenceUploadId.trim() ||
      !(await deps.evidenceExists(workspaceId, evidenceUploadId)))
  )
    throw err.orderError(
      'ORDER_CHECKS_INCOMPLETE',
      'Bukti foto wajib tersedia.'
    );

  const nextState = await basketStepReadiness(deps, b, checks, [
    ...done,
    record,
  ]);
  return {
    patch: {
      state: nextState,
      updatedAt: deps.now(),
      ...(i.step === 'label_manual'
        ? { labelStatus: 'label_created', awbNo }
        : {}),
      ...(i.step === 'pickup_arranged'
        ? { pickupStatus: 'pickup_arranged' }
        : {}),
    },
    event: {
      ...bk,
      action: record.step,
      result: nextState,
      actorId: record.actorId,
      rawStatus: order.rawStatus,
      sourceEventAt: order.sourceEventAt,
      evidenceUploadId,
      correlationId: i.correlationId,
    },
  };
}
