import {
  isShippedOrLater,
  resolveProviderOrderStatus,
  type MarketplaceProvider,
} from '@tokoboss/domain';
import type { ConnectionRecord } from '../integrations/integration-port-inputs';

export type OrderIntakeSkipReason =
  | 'connection_not_connected'
  | 'import_disabled'
  | 'cutover_not_stamped'
  | 'claim_not_owned';

/** Intake decision (RFC 08 row 34): no I/O, no state or stock is written. */
export type OrderIntakeClass =
  | { kind: 'skip'; reason: OrderIntakeSkipReason }
  | { kind: 'store_raw_only' }
  | { kind: 'historical' }
  | { kind: 'reserve_only' }
  | { kind: 'normal' };

export interface ClassifyOrderIntakeInput {
  connection: Pick<
    ConnectionRecord,
    'status' | 'orderImportEnabled' | 'orderAccountingCutoverAt' | 'removedAt'
  >;
  /** True when this store claim is owned by the importing workspace. */
  ownsClaim: boolean;
  provider: MarketplaceProvider;
  rawStatus: string | null;
  /** True only for the cutover import of open orders (D3). */
  isCutoverImport: boolean;
}

export function classifyOrderIntake(
  input: ClassifyOrderIntakeInput
): OrderIntakeClass {
  const { connection } = input;
  if (connection.status !== 'connected' || connection.removedAt)
    return { kind: 'skip', reason: 'connection_not_connected' };
  if (!connection.orderImportEnabled)
    return { kind: 'skip', reason: 'import_disabled' };
  if (!connection.orderAccountingCutoverAt)
    return { kind: 'skip', reason: 'cutover_not_stamped' };
  if (!input.ownsClaim) return { kind: 'skip', reason: 'claim_not_owned' };
  const status = resolveProviderOrderStatus(input.provider, input.rawStatus);
  if (!status.statusMapped) return { kind: 'store_raw_only' };
  if (!input.isCutoverImport) return { kind: 'normal' };
  const target = status.targetState;
  if (target === 'cancelled' || isShippedOrLater(target))
    return { kind: 'historical' };
  return { kind: 'reserve_only' };
}
