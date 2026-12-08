-- Order reserved stock, append-only order stock effects, sealed buyer PII, per-store order accounting cutover and order sync triggers (UTA-43 / User Story 07, RFC 08 task 3). Additive except the widened sync-event trigger CHECK; the inbound-events CHECK is 0025's.
CREATE TABLE "order_reserved_stock" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE cascade,
	"variant_id" uuid NOT NULL REFERENCES "catalog_variants"("id") ON DELETE cascade,
	"warehouse_id" uuid NOT NULL REFERENCES "catalog_warehouses"("id") ON DELETE restrict,
	"reserved_qty" integer DEFAULT 0 NOT NULL CHECK ("reserved_qty" >= 0),
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "order_reserved_stock_variant_warehouse_unique" ON "order_reserved_stock" USING btree ("variant_id","warehouse_id");
--> statement-breakpoint
CREATE TABLE "order_stock_effects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE cascade,
	"order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE cascade,
	"order_line_id" uuid NOT NULL REFERENCES "order_lines"("id") ON DELETE cascade,
	"basket_id" uuid REFERENCES "order_baskets"("id") ON DELETE set null,
	"variant_id" uuid NOT NULL REFERENCES "catalog_variants"("id") ON DELETE cascade,
	"warehouse_id" uuid NOT NULL REFERENCES "catalog_warehouses"("id") ON DELETE restrict,
	"effect_type" text NOT NULL CHECK ("effect_type" IN ('reserve', 'release', 'dispatch', 'shortfall_open', 'shortfall_post')),
	"qty" integer NOT NULL CHECK ("qty" > 0),
	"idempotency_key" text NOT NULL,
	"ledger_entry_id" uuid REFERENCES "catalog_stock_ledger"("id") ON DELETE set null,
	"actor_id" text,
	"correlation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "order_stock_effects_workspace_idempotency_unique" ON "order_stock_effects" USING btree ("workspace_id","idempotency_key");
--> statement-breakpoint
CREATE INDEX "order_stock_effects_order_line_created_idx" ON "order_stock_effects" USING btree ("order_line_id","created_at");
--> statement-breakpoint
CREATE TABLE "order_buyer_pii" (
	"order_id" uuid PRIMARY KEY NOT NULL REFERENCES "orders"("id") ON DELETE cascade,
	"workspace_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE cascade,
	"key_id" text NOT NULL,
	"nonce" text NOT NULL,
	"ciphertext" text NOT NULL,
	"auth_tag" text NOT NULL,
	"pii_expires_at" timestamp with time zone NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "order_buyer_pii_expires_idx" ON "order_buyer_pii" USING btree ("pii_expires_at");
--> statement-breakpoint
ALTER TABLE "marketplace_connections" ADD COLUMN "order_accounting_cutover_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "marketplace_connections" ADD COLUMN "order_accounting_cutover_by" text;
--> statement-breakpoint
ALTER TABLE "marketplace_connections" ADD CONSTRAINT "marketplace_connections_order_cutover_check" CHECK (("order_accounting_cutover_at" IS NULL) = ("order_accounting_cutover_by" IS NULL));
--> statement-breakpoint
ALTER TABLE "marketplace_inventory_sync_events" DROP CONSTRAINT IF EXISTS "marketplace_inventory_sync_events_trigger_check";
--> statement-breakpoint
ALTER TABLE "marketplace_inventory_sync_events" ADD CONSTRAINT "marketplace_inventory_sync_events_trigger_check" CHECK ("trigger" IN ('stock_adjustment', 'transfer_send', 'transfer_receive', 'transfer_cancel', 'stock_count_post', 'config_change', 'manual_retry', 'location_link', 'order_reserve', 'order_release', 'order_dispatch'));
