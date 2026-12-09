import type { OrderMappingReader } from './order-ports';
import type { OrderLineRecord } from './order-types';
import { resolveOrderLineMappings } from './resolve-order-line-mappings';

/** Pins variant, SKU code and mapping on each line at intake (RFC 08 row 36b-1). */
export async function pinOrderLineMappings(
  deps: { mappings: OrderMappingReader },
  input: { workspaceId: string; lines: OrderLineRecord[] }
): Promise<OrderLineRecord[]> {
  const { workspaceId, lines } = input;
  const found = await resolveOrderLineMappings(deps, {
    workspaceId,
    lines: lines.map((l) => ({
      channel: l.channel as NonNullable<OrderLineRecord['channel']>,
      shopExtId: l.shopExtId ?? '',
      platformSkuId: l.platformSkuId ?? '',
    })),
  });
  return lines.map((l, n) => {
    const m = found[n];
    if (m?.state !== 'mapped' || !l.channel) return l;
    return {
      ...l,
      mappingState: 'mapped',
      variantId: m.variantId,
      skuCodeSnapshot: m.skuCode,
      mappingId: m.mappingId,
    };
  });
}
