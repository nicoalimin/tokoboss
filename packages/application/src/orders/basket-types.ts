import type { OrderState } from '@tokoboss/domain';

/** US07 basket records (RFC 08 row 27b): mirrors of drizzle 0027. */
export type BasketPostingState =
  'none' | 'posted' | 'unposted_shortfall' | 'historical_not_posted';
interface Row {
  id: string;
  workspaceId: string;
  createdAt: Date;
}

/** One order_baskets row; `requiredChecks` is the per-basket check config. */
export interface BasketRecord extends Row {
  orderId: string;
  basketNo: number;
  warehouseId: string | null;
  state: OrderState | null;
  deadlineAt: Date | null;
  labelStatus: string | null;
  awbNo: string | null;
  pickupStatus: string | null;
  handoverAt: Date | null;
  handoverBy: string | null;
  requiredChecks: Record<string, unknown>;
  postingState: BasketPostingState;
  version: number;
  updatedAt: Date;
}

/** One order_basket_lines row; reserved + shortage <= outstanding. */
export interface BasketLineRecord extends Row {
  basketId: string;
  orderLineId: string;
  qty: number;
  reservedQty: number;
  shortageQty: number;
  shippedQty: number;
  cancelledQty: number;
  unpostedQty: number;
  version: number;
  updatedAt: Date;
}

/** One append-only order_basket_events row (basket timeline). */
export interface BasketEventRecord extends Row {
  basketId: string;
  action: string;
  result: string | null;
  actorId: string | null;
  rawStatus: string | null;
  sourceEventAt: Date | null;
  evidenceUploadId: string | null;
  correlationId: string | null;
}
