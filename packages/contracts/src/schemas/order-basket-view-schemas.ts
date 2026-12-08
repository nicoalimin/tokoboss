import { z } from 'zod';
import { MarketplaceProviderSchema } from './integrations';
import { OrderStateSchema } from './order-queue-schemas';

/** US07 basket drawer wire contract (RFC 08 row 22b); strict, buyer via D5. */
const Id = z.string().min(1);
const Qty = z.number().int().nonnegative();

export const OrderBasketLineSchema = z
  .object({
    lineId: Id,
    title: Id,
    skuCode: Id.nullable(),
    mappingState: z.enum(['mapped', 'needs_mapping']),
    qty: Qty,
    cancelledQty: Qty,
    shippedQty: Qty,
  })
  .strict();

export const OrderBasketReservationSchema = z
  .object({ lineId: Id, reservedQty: Qty, shortageQty: Qty })
  .strict();

export const OrderBasketTimelineEventSchema = z
  .object({
    eventId: Id,
    at: z.string().datetime(),
    actorKind: z.enum(['marketplace', 'system', 'user']),
    actorName: Id.nullable(),
    rawStatus: Id.nullable(),
    message: Id,
  })
  .strict();

/** Expired PII (D5) is `{ redacted: true }`; Staff phone is masked (D12). */
export const OrderBasketBuyerSchema = z.discriminatedUnion('redacted', [
  z.object({ redacted: z.literal(true) }).strict(),
  z
    .object({ redacted: z.literal(false), name: Id, phone: Id, address: Id })
    .strict(),
]);

export const OrderBasketViewSchema = z
  .object({
    orderId: Id,
    basketId: Id,
    orderNo: Id,
    provider: z.union([MarketplaceProviderSchema, z.literal('manual')]),
    state: OrderStateSchema,
    version: z.number().int().positive(),
    lines: z.array(OrderBasketLineSchema),
    reservations: z.array(OrderBasketReservationSchema),
    timeline: z.array(OrderBasketTimelineEventSchema),
    freshness: z
      .object({ asOf: z.string().datetime(), stale: z.boolean() })
      .strict(),
    buyer: OrderBasketBuyerSchema,
  })
  .strict();
export type OrderBasketView = z.infer<typeof OrderBasketViewSchema>;
