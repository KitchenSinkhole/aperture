DELETE FROM "ap_event_kind" WHERE "kind" = 'api.sync_changed';--> statement-breakpoint
DROP SEQUENCE IF EXISTS "ap_realtime_transient_event_seq";--> statement-breakpoint
DROP TABLE "ap_user_api_socket_ticket";--> statement-breakpoint
ALTER TABLE "ap_map_api_token" DROP COLUMN "rotated_from_token_id";--> statement-breakpoint
ALTER TABLE "ap_map" DROP COLUMN "api_sync";