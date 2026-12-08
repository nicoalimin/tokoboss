import { z } from 'zod';

/** US07 manual order draft wire contracts (RFC 08 row 24); strict, versioned. */
const Id = z.string().min(1);
const V = { expectedVersion: z.number().int().positive() };

/** Source kind: pasted text, CSV/spreadsheet upload, or screenshot/photo/PDF. */
export const ManualDraftCreateSchema = z.discriminatedUnion('source', [
  z.object({ source: z.literal('paste'), text: Id.max(20000) }).strict(),
  z.object({ source: z.literal('csv'), uploadId: Id }).strict(),
  z.object({ source: z.literal('file'), uploadId: Id }).strict(),
]);
export type ManualDraftCreate = z.infer<typeof ManualDraftCreateSchema>;

export const ManualDraftItemSchema = z
  .object({ variantId: Id, qty: z.number().int().positive() })
  .strict();
export type ManualDraftItem = z.infer<typeof ManualDraftItemSchema>;

/** Every field optional; `deadline: null` clears it (Tanpa SLA). */
export const ManualDraftUpdateSchema = z
  .object({
    customerName: z.string().trim().min(1).max(200).optional(),
    phone: z.string().trim().min(5).max(32).optional(),
    address: z.string().trim().min(1).max(1000).optional(),
    items: z.array(ManualDraftItemSchema).min(1).max(100).optional(),
    warehouseId: Id.optional(),
    deadline: z.string().datetime({ offset: true }).nullable().optional(),
    ...V,
  })
  .strict();
export type ManualDraftUpdate = z.infer<typeof ManualDraftUpdateSchema>;

export const ManualDraftConfirmSchema = z
  .object({ reviewed: z.literal(true), ...V })
  .strict();
export type ManualDraftConfirm = z.infer<typeof ManualDraftConfirmSchema>;
