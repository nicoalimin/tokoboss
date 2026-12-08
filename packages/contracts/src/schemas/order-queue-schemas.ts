import { z } from 'zod';
import { MarketplaceProviderSchema } from './integrations';

/** US07 order queue wire contracts (RFC 08 row 22a); strict, no buyer PII (D5). */
export const OrderStateSchema = z.enum([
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
]);

/** Tab `all` = Semua; `exception` = Semua / Perlu tindakan / Tanpa. */
export const OrderQueueQuerySchema = z
  .object({
    tab: z.union([z.literal('all'), OrderStateSchema]).default('all'),
    provider: z
      .union([MarketplaceProviderSchema, z.literal('manual')])
      .optional(),
    storeId: z.string().min(1).optional(),
    warehouseId: z.string().min(1).optional(),
    exception: z.enum(['all', 'needs_action', 'none']).default('all'),
    search: z.string().trim().min(1).max(100).optional(),
    cursor: z.string().min(1).optional(),
    limit: z.number().int().positive().max(100).default(25),
  })
  .strict();
export type OrderQueueQuery = z.infer<typeof OrderQueueQuerySchema>;

export const OrderQueueItemSchema = z
  .object({
    orderId: z.string().min(1),
    basketId: z.string().min(1).nullable(),
    orderNo: z.string().min(1),
    provider: z.union([MarketplaceProviderSchema, z.literal('manual')]),
    storeId: z.string().min(1).nullable(),
    warehouseId: z.string().min(1).nullable(),
    state: OrderStateSchema,
    statusMapped: z.boolean(),
    needsAction: z.boolean(),
    stale: z.boolean(),
    deadlineAt: z.string().datetime().nullable(),
    lineCount: z.number().int().nonnegative(),
    qtyOrdered: z.number().int().nonnegative(),
    version: z.number().int().positive(),
  })
  .strict();
export type OrderQueueItem = z.infer<typeof OrderQueueItemSchema>;

export const OrderQueueKpiSchema = z
  .object({
    inScope: z.number().int().nonnegative(),
    needsAction: z.number().int().nonnegative(),
    dueWithin2h: z.number().int().nonnegative(),
    drafts: z.number().int().nonnegative(),
  })
  .strict();
export type OrderQueueKpi = z.infer<typeof OrderQueueKpiSchema>;
