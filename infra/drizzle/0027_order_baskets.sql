-- Order baskets, basket lines, append-only basket timeline and basket chat (UTA-43 / User Story 07, RFC 08 task 2). Additive only. Stock effects and buyer PII live in 0028.
CREATE TABLE "order_baskets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE cascade,
	"order_id" uuid NOT NULL REFERENCES "orders"("id") ON DELETE cascade,
	"basket_no" integer NOT NULL CHECK ("basket_no" >= 1),
	"warehouse_id" uuid REFERENCES "catalog_warehouses"("id") ON DELETE set null,
	"state" text CHECK ("state" IS NULL OR "state" IN ('draft', 'awaiting_payment', 'ready', 'processing', 'ready_to_handover', 'shipped', 'delivered', 'completed', 'cancelled', 'return_rts')),
	"deadline_at" timestamp with time zone,
	"label_status" text,
	"awb_no" text,
	"pickup_status" text,
	"handover_at" timestamp with time zone,
	"handover_by" text,
	"required_checks" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"posting_state" text DEFAULT 'none' NOT NULL CHECK ("posting_state" IN ('none', 'posted', 'unposted_shortfall', 'historical_not_posted')),
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "order_baskets_order_basket_no_unique" ON "order_baskets" USING btree ("order_id","basket_no");
--> statement-breakpoint
CREATE INDEX "order_baskets_workspace_warehouse_state_idx" ON "order_baskets" USING btree ("workspace_id","warehouse_id","state");
--> statement-breakpoint
CREATE INDEX "order_baskets_workspace_deadline_idx" ON "order_baskets" USING btree ("workspace_id","deadline_at");
--> statement-breakpoint
CREATE TABLE "order_basket_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE cascade,
	"basket_id" uuid NOT NULL REFERENCES "order_baskets"("id") ON DELETE cascade,
	"order_line_id" uuid NOT NULL REFERENCES "order_lines"("id") ON DELETE cascade,
	"qty" integer NOT NULL CHECK ("qty" >= 0),
	"reserved_qty" integer DEFAULT 0 NOT NULL CHECK ("reserved_qty" >= 0),
	"shortage_qty" integer DEFAULT 0 NOT NULL CHECK ("shortage_qty" >= 0),
	"shipped_qty" integer DEFAULT 0 NOT NULL CHECK ("shipped_qty" >= 0),
	"cancelled_qty" integer DEFAULT 0 NOT NULL CHECK ("cancelled_qty" >= 0),
	"unposted_qty" integer DEFAULT 0 NOT NULL CHECK ("unposted_qty" >= 0),
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_basket_lines_outstanding_check" CHECK ("reserved_qty" + "shortage_qty" <= "qty" - "shipped_qty" - "cancelled_qty")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "order_basket_lines_basket_order_line_unique" ON "order_basket_lines" USING btree ("basket_id","order_line_id");
--> statement-breakpoint
CREATE INDEX "order_basket_lines_order_line_idx" ON "order_basket_lines" USING btree ("order_line_id");
--> statement-breakpoint
CREATE TABLE "order_basket_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE cascade,
	"basket_id" uuid NOT NULL REFERENCES "order_baskets"("id") ON DELETE cascade,
	"action" text NOT NULL,
	"result" text,
	"actor_id" text,
	"raw_status" text,
	"source_event_at" timestamp with time zone,
	"evidence_upload_id" uuid REFERENCES "file_uploads"("id") ON DELETE set null,
	"correlation_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "order_basket_events_basket_created_idx" ON "order_basket_events" USING btree ("basket_id","created_at");
--> statement-breakpoint
CREATE TABLE "order_basket_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL REFERENCES "public"."tenants"("id") ON DELETE cascade,
	"basket_id" uuid NOT NULL REFERENCES "order_baskets"("id") ON DELETE cascade,
	"author_id" text NOT NULL,
	"body" text NOT NULL CHECK (length("body") > 0),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "order_basket_messages_basket_created_idx" ON "order_basket_messages" USING btree ("basket_id","created_at");
