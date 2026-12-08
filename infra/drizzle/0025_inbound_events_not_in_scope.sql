-- RFC 08 hotfix H1 / D15: processInboundEvent writes status 'not_in_scope' (every non-Story-20 push), which the 0021 CHECK rejected. Widen the CHECK. Additive only.
ALTER TABLE "marketplace_inbound_events" DROP CONSTRAINT IF EXISTS "marketplace_inbound_events_status_check";
--> statement-breakpoint
ALTER TABLE "marketplace_inbound_events" ADD CONSTRAINT "marketplace_inbound_events_status_check" CHECK ("status" IN ('received', 'processed', 'ignored', 'not_in_scope', 'failed'));
