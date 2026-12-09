import type { MarketplaceProvider } from '@tokoboss/domain';
import type { OrderMappingReader } from './order-ports';

/** Order line mapping resolution (RFC 08 row 33). Never reads store SKU text. */
export interface OrderLineMappingKey {
  channel: MarketplaceProvider;
  shopExtId: string;
  platformSkuId: string;
}

export type OrderLineMappingResolution =
  | {
      state: 'mapped';
      variantId: string;
      skuCode: string;
      mappingId: string;
    }
  | { state: 'needs_mapping' };

/** Resolves each line by its platform tuple only; results keep input order. */
export async function resolveOrderLineMappings(
  deps: { mappings: OrderMappingReader },
  input: { workspaceId: string; lines: OrderLineMappingKey[] }
): Promise<OrderLineMappingResolution[]> {
  const results: OrderLineMappingResolution[] = [];
  for (const line of input.lines) {
    const hit =
      line.shopExtId && line.platformSkuId
        ? await deps.mappings.resolve({
            workspaceId: input.workspaceId,
            channel: line.channel,
            shopExtId: line.shopExtId,
            platformSkuId: line.platformSkuId,
          })
        : null;
    results.push(
      hit ? { state: 'mapped', ...hit } : { state: 'needs_mapping' }
    );
  }
  return results;
}
