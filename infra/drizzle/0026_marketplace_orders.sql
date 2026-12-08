-- Marketplace + manual orders and order lines (UTA-43 / User Story 07, RFC 08 task 1). Additive only. 0025 is the D15 hotfix (UTA-1151); buyer PII lives in 0028.
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE cascade,
	"source" text NOT NULL CHECK ("source" IN ('shopee', 'tiktok_shop', 'blibli', 'manual')),
	"provider_store_id" text,
	"source_order_id" text,
	"state" text CHECK ("state" IS NULL OR "state" IN ('draft', 'awaiting_payment', 'ready', 'processing', 'ready_to_handover', 'shipped', 'delivered', 'completed', 'cancelled', 'return_rts')),
	"raw_status" text,
	"status_mapped" boolean DEFAULT false NOT NULL,
	"is_historical" boolean DEFAULT false NOT NULL,
	"source_event_at" timestamp with time zone,
	"source_revision" bigint,
	"last_source_refresh_at" timestamp with time zone,
	"ship_by_at" timestamp with time zone,
	"fulfilled_outside" boolean DEFAULT false NOT NULL,
	"detail_pending" boolean DEFAULT false NOT NULL,
	"terminal_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_marketplace_identity_check" CHECK ("source" = 'manual' OR ("provider_store_id" IS NOT NULL AND "source_order_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "orders_workspace_source_store_order_unique" ON "orders" USING btree ("workspace_id","source","provider_store_id","source_order_id");
--> statement-breakpoint
CREATE INDEX "orders_workspace_state_idx" ON "orders" USING btree ("workspace_id","state");
--> statement-breakpoint
CREATE INDEX "orders_workspace_created_idx" ON "orders" USING btree ("workspace_id","created_at" DESC);
--> statement-breakpoint
CREATE TABLE "order_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE cascade,
	"order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE cascade,
	"source_line_id" text NOT NULL,
	"channel" text CHECK ("channel" IS NULL OR "channel" IN ('shopee', 'tiktok_shop', 'blibli')),
	"shop_ext_id" text,
	"platform_sku_id" text,
	"store_sku_text" text,
	"variant_id" uuid REFERENCES "catalog_variants"("id") ON DELETE set null,
	"sku_code_snapshot" text,
	"mapping_id" uuid REFERENCES "catalog_channel_mappings"("id") ON DELETE set null,
	"mapping_state" text DEFAULT 'needs_mapping' NOT NULL CHECK ("mapping_state" IN ('mapped', 'needs_mapping')),
	"ordered_qty" integer NOT NULL CHECK ("ordered_qty" >= 0),
	"cancelled_qty" integer DEFAULT 0 NOT NULL CHECK ("cancelled_qty" >= 0),
	"shipped_qty" integer DEFAULT 0 NOT NULL CHECK ("shipped_qty" >= 0),
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "order_lines_order_source_line_unique" ON "order_lines" USING btree ("order_id","source_line_id");
--> statement-breakpoint
CREATE INDEX "order_lines_workspace_variant_idx" ON "order_lines" USING btree ("workspace_id","variant_id");
--> statement-breakpoint
CREATE INDEX "order_lines_workspace_store_sku_idx" ON "order_lines" USING btree ("workspace_id","channel","shop_ext_id","platform_sku_id");
