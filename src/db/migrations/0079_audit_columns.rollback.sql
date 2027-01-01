-- Rollback of 0079_audit_columns.sql. Drops the audit columns, and with them the
-- four indexes built on them. Loses previous values and stored jump logs
-- (`audit`), which exist nowhere else; the other four columns can be rebuilt
-- from `payload`.
--
-- `pg_trgm` stays installed: a fresh database gets it from
-- docker/postgres/initdb/01-extensions.sql, not from the migration.

ALTER TABLE "ap_map_event" DROP COLUMN "audit";--> statement-breakpoint
ALTER TABLE "ap_map_event" DROP COLUMN "search_text";--> statement-breakpoint
ALTER TABLE "ap_map_event" DROP COLUMN "changed";--> statement-breakpoint
ALTER TABLE "ap_map_event" DROP COLUMN "system_ids";--> statement-breakpoint
ALTER TABLE "ap_map_event" DROP COLUMN "subject_id";
