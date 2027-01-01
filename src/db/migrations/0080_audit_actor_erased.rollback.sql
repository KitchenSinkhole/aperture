-- Rollback of 0080_audit_actor_erased.sql. Loses which events were made by pilots
-- deleted since; it cannot be rebuilt.

DROP TRIGGER "tg_map_event_actor_erased" ON "ap_map_event";--> statement-breakpoint
DROP FUNCTION "fn_map_event_actor_erased"();--> statement-breakpoint
ALTER TABLE "ap_map_event" DROP COLUMN "actor_erased";
