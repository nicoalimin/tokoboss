import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  relations,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { marketplaceConnections } from './marketplace-connections';
import { tenants } from './tenants';
import { utcCreatedAt, utcTimestamps, uuidPk } from './helpers';
import type { ProductPicture } from '@tokoboss/application';

/**
 * Catalog domain tables (UTA-75, Story 01).
 *
 * Tenancy: every row carries `workspace_id → tenants.id` (a workspace IS
 * the tenant boundary, same as `jobs` / `workspace_members`). All reads
 * and writes are workspace-scoped in `DrizzleCatalogStore`.
 *
 * - `catalog_products` → `catalog_variants`: one product, ≥1 variants.
 *   Each variant owns one SKU TokoBoss code, unique per workspace.
 * - `catalog_warehouses`: workspace-scoped warehouse master data with an
 *   `active | deactivated` status (adjustments into deactivated warehouses
 *   are rejected instead of silently applied).
 * - `catalog_inventory_levels`: SoT read model for on-hand qty, derived
 *   ONLY from `catalog_stock_ledger` entries (never edited directly).
 * - `catalog_stock_ledger`: append-only stock source of truth.
 *   `idempotency_key` (nullable, unique per workspace when present)
 *   dedupes retried adjustments (UTA-81, Story 05).
 * - `catalog_stock_settings`: one row per workspace (lazy-created);
 *   `allow_negative` (default false, Admin-only toggle) gates oversell
 *   (UTA-81, Story 05).
 * - `catalog_channel_mappings`: `(channel, shop_ext_id, platform_sku_id)`
 *   → SKU TokoBoss. Stub-ready for Story 03–04; no live marketplace calls
 *   touch this table in Story 01.
 *
 * Removal is archive-only (`status = 'archived'`); there is deliberately
 * no delete path in the store.
 */
export const catalogProducts = pgTable(
  'catalog_products',
  {
    id: uuidPk(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    description: text('description'),
    unit: text('unit').notNull().default('pcs'),
    pictures: jsonb('pictures').$type<ProductPicture[]>().notNull().default([]),
    status: text('status').notNull().default('active'),
    version: integer('version').notNull().default(1),
    ...utcTimestamps(),
  },
  (t) => [index('catalog_products_workspace_idx').on(t.workspaceId)]
);

export const catalogVariants = pgTable(
  'catalog_variants',
  {
    id: uuidPk(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    productId: uuid('product_id')
      .notNull()
      .references(() => catalogProducts.id, { onDelete: 'cascade' }),
    skuCode: text('sku_code').notNull(),
    name: text('name'),
    barcode: text('barcode'),
    sellingPriceCents: integer('selling_price_cents').notNull(),
    currency: text('currency').notNull().default('IDR'),
    hppCents: integer('hpp_cents'),
    costSource: text('cost_source'),
    minStockQty: integer('min_stock_qty'),
    leadTimeDays: integer('lead_time_days'),
    maxStockQty: integer('max_stock_qty'),
    listingName: text('listing_name'),
    status: text('status').notNull().default('active'),
    version: integer('version').notNull().default(1),
    ...utcTimestamps(),
  },
  (t) => [
    uniqueIndex('catalog_variants_workspace_sku_unique').on(
      t.workspaceId,
      t.skuCode
    ),
    index('catalog_variants_workspace_product_idx').on(
      t.workspaceId,
      t.productId
    ),
    index('catalog_variants_workspace_barcode_idx').on(
      t.workspaceId,
      t.barcode
    ),
  ]
);

export const catalogWarehouses = pgTable(
  'catalog_warehouses',
  {
    id: uuidPk(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    status: text('status').notNull().default('active'),
    version: integer('version').notNull().default(1),
    ...utcTimestamps(),
  },
  (t) => [
    uniqueIndex('catalog_warehouses_workspace_code_unique').on(
      t.workspaceId,
      t.code
    ),
    index('catalog_warehouses_workspace_idx').on(t.workspaceId),
  ]
);

export const catalogInventoryLevels = pgTable(
  'catalog_inventory_levels',
  {
    id: uuidPk(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => catalogVariants.id, { onDelete: 'cascade' }),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => catalogWarehouses.id, { onDelete: 'restrict' }),
    qty: integer('qty').notNull().default(0),
    version: integer('version').notNull().default(1),
    ...utcTimestamps(),
  },
  (t) => [
    uniqueIndex('catalog_levels_variant_warehouse_unique').on(
      t.variantId,
      t.warehouseId
    ),
    index('catalog_levels_workspace_variant_idx').on(
      t.workspaceId,
      t.variantId
    ),
  ]
);

export const catalogStockLedger = pgTable(
  'catalog_stock_ledger',
  {
    id: uuidPk(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => catalogVariants.id, { onDelete: 'cascade' }),
    warehouseId: uuid('warehouse_id')
      .notNull()
      .references(() => catalogWarehouses.id, { onDelete: 'restrict' }),
    delta: integer('delta').notNull(),
    balanceAfter: integer('balance_after').notNull(),
    reason: text('reason').notNull(),
    actorId: text('actor_id'),
    correlationId: text('correlation_id'),
    idempotencyKey: text('idempotency_key'),
    createdAt: utcCreatedAt(),
  },
  (t) => [
    index('catalog_ledger_variant_warehouse_created_idx').on(
      t.variantId,
      t.warehouseId,
      t.createdAt
    ),
    index('catalog_ledger_workspace_variant_idx').on(
      t.workspaceId,
      t.variantId
    ),
    uniqueIndex('catalog_ledger_workspace_idempotency_unique')
      .on(t.workspaceId, t.idempotencyKey)
      .where(sql`idempotency_key is not null`),
  ]
);

/**
 * Per-workspace stock policy (UTA-81, Story 05).
 *
 * Single row per workspace, created lazily on first read/adjustment.
 * `allowNegative` defaults to false (oversell rejected); an Admin-only
 * API toggles it. `version` guards concurrent toggles (CAS).
 */
export const catalogStockSettings = pgTable('catalog_stock_settings', {
  workspaceId: uuid('workspace_id')
    .primaryKey()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  allowNegative: boolean('allow_negative').notNull().default(false),
  version: integer('version').notNull().default(1),
  ...utcTimestamps(),
});

export const catalogChannelMappings = pgTable(
  'catalog_channel_mappings',
  {
    id: uuidPk(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => catalogVariants.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(),
    shopExtId: text('shop_ext_id').notNull(),
    platformSkuId: text('platform_sku_id').notNull(),
    sellerSkuHint: text('seller_sku_hint'),
    barcodeHint: text('barcode_hint'),
    listingName: text('listing_name'),
    /** RFC 05 / Story 03 provenance (migration 0023). */
    connectionId: uuid('connection_id').references(
      () => marketplaceConnections.id,
      { onDelete: 'set null' }
    ),
    externalItemId: text('external_item_id'),
    variantName: text('variant_name'),
    mappedBy: text('mapped_by'),
    version: integer('version').notNull().default(1),
    archivedAt: timestamp('archived_at', {
      withTimezone: true,
      mode: 'date',
    }),
    ...utcTimestamps(),
  },
  (t) => [
    uniqueIndex('catalog_mappings_workspace_channel_shop_platform_unique').on(
      t.workspaceId,
      t.channel,
      t.shopExtId,
      t.platformSkuId
    ),
    index('catalog_mappings_workspace_variant_idx').on(
      t.workspaceId,
      t.variantId
    ),
  ]
);

/**
 * Per-variant recommendation UI state (UTA-146 Slice 1c / Story 11).
 *
 * One row per (workspace, variant). `status` is `active` | `dismissed` |
 * `snoozed`. `snoozedUntil` is set only when status is snoozed.
 * `suggestedReorderQtyOverride` holds a seller edit of suggested qty.
 * Absent row means default active (no override).
 */
export const catalogRecommendationStates = pgTable(
  'catalog_recommendation_states',
  {
    id: uuidPk(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    variantId: uuid('variant_id')
      .notNull()
      .references(() => catalogVariants.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('active'),
    snoozedUntil: timestamp('snoozed_until', {
      withTimezone: true,
      mode: 'date',
    }),
    suggestedReorderQtyOverride: integer('suggested_reorder_qty_override'),
    version: integer('version').notNull().default(1),
    ...utcTimestamps(),
  },
  (t) => [
    uniqueIndex('catalog_recommendation_states_workspace_variant_unique').on(
      t.workspaceId,
      t.variantId
    ),
    index('catalog_recommendation_states_workspace_status_idx').on(
      t.workspaceId,
      t.status
    ),
  ]
);

export const catalogWarehouseTransfers = pgTable(
  'catalog_warehouse_transfers',
  {
    id: uuidPk('id').default(sql`gen_random_uuid()`),
    workspaceId: uuid('workspace_id').notNull(),
    sourceWarehouseId: uuid('source_warehouse_id').notNull(),
    destinationWarehouseId: uuid('destination_warehouse_id').notNull(),
    referenceCode: text('reference_code').notNull(),
    status: text('status')
      .notNull()
      .default('draft')
      .$type<'draft' | 'sent' | 'received' | 'cancelled'>(),
    version: integer('version').notNull().default(1),
    ...utcTimestamps(),
  },
  (t) => [
    index('catalog_transfers_workspace_source_idx').on(
      t.workspaceId,
      t.sourceWarehouseId
    ),
    index('catalog_transfers_workspace_dest_idx').on(
      t.workspaceId,
      t.destinationWarehouseId
    ),
    index('catalog_transfers_workspace_status_idx').on(t.workspaceId, t.status),
  ]
);

export const catalogTransferItems = pgTable(
  'catalog_transfer_items',
  {
    id: uuidPk('id').default(sql`gen_random_uuid()`),
    transferId: uuid('transfer_id').notNull(),
    variantId: uuid('variant_id').notNull(),
    quantityRequested: integer('quantity_requested').notNull().default(0),
    quantitySent: integer('quantity_sent').notNull().default(0),
    quantityReceived: integer('quantity_received').notNull().default(0),
    quantityDamaged: integer('quantity_damaged').notNull().default(0),
    quantityCancelled: integer('quantity_cancelled').notNull().default(0),
    version: integer('version').notNull().default(1),
    ...utcTimestamps(),
  },
  (t) => [
    index('catalog_transfer_items_transfer_idx').on(t.transferId),
    index('catalog_transfer_items_variant_idx').on(t.variantId),
  ]
);

export const catalogWarehouseTransferItemRelations = relations(
  catalogWarehouseTransfers,
  ({ many }) => {
    return {
      items: many(catalogTransferItems),
    };
  }
);
export type CatalogProductRow = typeof catalogProducts.$inferSelect;
export type NewCatalogProductRow = typeof catalogProducts.$inferInsert;
export type CatalogVariantRow = typeof catalogVariants.$inferSelect;
export type NewCatalogVariantRow = typeof catalogVariants.$inferInsert;
export type CatalogWarehouseRow = typeof catalogWarehouses.$inferSelect;
export type NewCatalogWarehouseRow = typeof catalogWarehouses.$inferInsert;
export type CatalogInventoryLevelRow =
  typeof catalogInventoryLevels.$inferSelect;
export type CatalogStockLedgerRow = typeof catalogStockLedger.$inferSelect;
export type CatalogStockSettingsRow = typeof catalogStockSettings.$inferSelect;
export type CatalogChannelMappingRow =
  typeof catalogChannelMappings.$inferSelect;
export type CatalogRecommendationStateRow =
  typeof catalogRecommendationStates.$inferSelect;
export type NewCatalogRecommendationStateRow =
  typeof catalogRecommendationStates.$inferInsert;
export type CatalogWarehouseTransferRow =
  typeof catalogWarehouseTransfers.$inferSelect;
export type CatalogTransferItemRow = typeof catalogTransferItems.$inferSelect;
