import type { BasketRecord } from './basket-types';
import type {
  RecordBasketStepDeps,
  RecordBasketStepInput,
} from './basket-step-types';
import { prepareBasketStep } from './prepare-basket-step';

/** RFC 08 row 42a3: persist one basket step and its timeline event; no stock. */
export function recordBasketStep(
  deps: RecordBasketStepDeps,
  i: RecordBasketStepInput
): Promise<BasketRecord> {
  return deps.tx(async () => {
    const { patch, event } = await prepareBasketStep(deps, i);
    const saved = await deps.baskets.update({
      workspaceId: i.workspaceId,
      basketId: i.basketId,
      expectedVersion: i.expectedVersion,
      patch,
    });
    await deps.baskets.appendEvent(event);
    return saved;
  });
}
