import type * as A from './basket-allocation-access';
import type * as B from './basket-types';
import type { RecordBasketStepDeps } from './basket-step-types';
import * as S from './plan-basket-split';
import { prepareBasketAllocation } from './prepare-basket-allocation';
import { splitCapability } from './split-capability';

export type SplitBasketInput = Omit<
  A.AllocateBasketWarehouseInput,
  'warehouseId'
> & { lines: { lineId: string; qty: number }[] };

export interface SplitBasketDeps
  extends
    A.BasketAllocationAccessDeps,
    Pick<RecordBasketStepDeps, 'tx' | 'now'> {
  baskets: Omit<RecordBasketStepDeps['baskets'], 'listEvents'> & {
    create(b: B.BasketRecord): Promise<B.BasketRecord>;
    /** Upserts a line by id; throws on a stale version. */
    saveLine(line: B.BasketLineRecord): Promise<void>;
  };
  newId(): string;
  providerSplitSupported(source: string): boolean;
}

/** RFC 08 row 44b2: move disjoint unshipped units to a new basket in the same warehouse; reservations move, never re-reserve. */
export function splitBasket(deps: SplitBasketDeps, i: SplitBasketInput) {
  return deps.tx(async () => {
    const { workspaceId, orderId, basketId, correlationId } = i;
    const all = await deps.baskets.listByOrder({ workspaceId, orderId });
    const src = all.find((x) => x.id === basketId);
    const p = await prepareBasketAllocation(deps, {
      ...i,
      warehouseId: src?.warehouseId ?? '',
    });
    const { order, basket: b } = p;
    const cap = splitCapability({
      order,
      providerSplitSupported: deps.providerSplitSupported(order.source),
    });
    if (cap.kind === 'seller_center') return cap;
    const moves = S.planBasketSplit(
      p.lines.map((x) => x.line),
      i.lines
    );
    const now = deps.now();
    const patch = S.invalidatedBasketPatch(b, now);
    const saved = await deps.baskets.update({
      workspaceId,
      basketId,
      expectedVersion: i.expectedVersion,
      patch,
    });
    const created = await deps.baskets.create({
      ...b,
      ...patch,
      id: deps.newId(),
      basketNo: Math.max(...all.map((x) => x.basketNo)) + 1,
      version: 1,
      createdAt: now,
    });
    for (const m of moves) {
      const target = { id: deps.newId(), basketId: created.id, now };
      for (const line of S.splitLineRecords(m, target))
        await deps.baskets.saveLine(line);
    }
    const ev = {
      workspaceId,
      actorId: i.ctx.userId,
      rawStatus: order.rawStatus,
      sourceEventAt: order.sourceEventAt,
      evidenceUploadId: null,
      correlationId,
    };
    for (const x of [saved, created])
      for (const [action, result] of [
        ['basket_split', created.id],
        ['checks_invalidated', x.state],
      ] as const)
        await deps.baskets.appendEvent({
          ...ev,
          basketId: x.id,
          action,
          result,
        });
    return { kind: 'split' as const, basket: saved, created, moves };
  });
}
