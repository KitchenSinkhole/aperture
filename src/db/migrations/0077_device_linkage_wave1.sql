-- Device linkage wave 1: token client attribution and multi-map device sessions.
--
-- Rollback: src/db/migrations/0077_device_linkage_wave1.rollback.sql.

ALTER TABLE "ap_map_api_token" ADD COLUMN "client" text;--> statement-breakpoint
ALTER TABLE "ap_user_api_device" ADD COLUMN "multiple_maps" boolean DEFAULT false NOT NULL;