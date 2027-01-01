-- Audit console columns on `ap_map_event`: `subject_id`, `system_ids`,
-- `changed`, `search_text` and `audit`, written by `commitMapEvent` with the
-- event. `fn_map_event_notify` publishes `payload` only, so none of them is
-- broadcast.
--
-- The indexes are declared on the partitioned parent, so every existing and
-- future monthly partition gets them. Trigram search needs `pg_trgm`, a trusted
-- extension: the database owner can create it without being a superuser.
--
-- Rollback: src/db/migrations/0079_audit_columns.rollback.sql.

CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
ALTER TABLE "ap_map_event" ADD COLUMN "subject_id" bigint;--> statement-breakpoint
ALTER TABLE "ap_map_event" ADD COLUMN "system_ids" bigint[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "ap_map_event" ADD COLUMN "changed" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "ap_map_event" ADD COLUMN "search_text" text;--> statement-breakpoint
ALTER TABLE "ap_map_event" ADD COLUMN "audit" jsonb;--> statement-breakpoint
CREATE INDEX "ap_map_event_subject_idx" ON "ap_map_event" USING btree ("map_id","subject_id","occurred_at") WHERE "ap_map_event"."subject_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "ap_map_event_system_ids_idx" ON "ap_map_event" USING gin ("system_ids");--> statement-breakpoint
CREATE INDEX "ap_map_event_changed_idx" ON "ap_map_event" USING gin ("changed");--> statement-breakpoint
CREATE INDEX "ap_map_event_search_text_idx" ON "ap_map_event" USING gin ("search_text" gin_trgm_ops);
