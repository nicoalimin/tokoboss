import { z } from 'zod';

/** US07 operator action wire contracts (RFC 08 row 23); strict, versioned. */
const Id = z.string().min(1);
const Reason = z.string().trim().min(1).max(500);
const V = { expectedVersion: z.number().int().positive() };

export const OrderBasketStepSchema = z.discriminatedUnion('step', [
  z
    .object({
      step: z.literal('label_manual'),
      awbNo: z.string().trim().min(1).max(64),
      ...V,
    })
    .strict(),
  z.object({ step: z.literal('provider_label'), ...V }).strict(),
  z.object({ step: z.literal('photo'), uploadId: Id, ...V }).strict(),
  z.object({ step: z.literal('approve'), ...V }).strict(),
  z.object({ step: z.literal('pack'), ...V }).strict(),
  z.object({ step: z.literal('pickup_arranged'), ...V }).strict(),
]);
export type OrderBasketStep = z.infer<typeof OrderBasketStepSchema>;

export const OrderBasketHandoverSchema = z
  .object({ evidenceUploadId: Id, ...V })
  .strict();
export type OrderBasketHandover = z.infer<typeof OrderBasketHandoverSchema>;

export const OrderBasketAllocationSchema = z
  .object({ warehouseId: Id, ...V })
  .strict();
export type OrderBasketAllocation = z.infer<typeof OrderBasketAllocationSchema>;

/** Whole-unit line quantities; a line may appear once per request. */
const LineQtys = z
  .array(z.object({ lineId: Id, qty: z.number().int().positive() }).strict())
  .min(1)
  .refine((a) => new Set(a.map((l) => l.lineId)).size === a.length, {
    message: 'duplicate lineId',
  });

export const OrderBasketSplitSchema = z
  .object({ lines: LineQtys, warehouseId: Id.optional(), ...V })
  .strict();
export type OrderBasketSplit = z.infer<typeof OrderBasketSplitSchema>;

export const OrderCancelLinesSchema = z
  .object({ lines: LineQtys, reason: Reason, ...V })
  .strict();
export type OrderCancelLines = z.infer<typeof OrderCancelLinesSchema>;

export const OrderStockActionSchema = z
  .object({
    action: z.enum(['retry_shortage', 'negative_exception', 'post_shortfall']),
    reason: Reason,
    ...V,
  })
  .strict();
export type OrderStockAction = z.infer<typeof OrderStockActionSchema>;

export const OrderBasketMessageSchema = z
  .object({ body: z.string().trim().min(1).max(1000), ...V })
  .strict();
export type OrderBasketMessage = z.infer<typeof OrderBasketMessageSchema>;
