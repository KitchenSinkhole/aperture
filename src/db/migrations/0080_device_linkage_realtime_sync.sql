CREATE TABLE "ap_user_api_socket_ticket" (
	"ticket_hash" text PRIMARY KEY NOT NULL,
	"token_id" bigint NOT NULL,
	"map_id" bigint NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ap_map" ADD COLUMN "api_sync" jsonb;--> statement-breakpoint
ALTER TABLE "ap_map_api_token" ADD COLUMN "rotated_from_token_id" bigint;--> statement-breakpoint
ALTER TABLE "ap_user_api_socket_ticket" ADD CONSTRAINT "ap_user_api_socket_ticket_token_id_ap_map_api_token_id_fk" FOREIGN KEY ("token_id") REFERENCES "public"."ap_map_api_token"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ap_user_api_socket_ticket" ADD CONSTRAINT "ap_user_api_socket_ticket_map_id_ap_map_id_fk" FOREIGN KEY ("map_id") REFERENCES "public"."ap_map"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ap_user_api_socket_ticket_token_id_idx" ON "ap_user_api_socket_ticket" USING btree ("token_id");--> statement-breakpoint
CREATE INDEX "ap_user_api_socket_ticket_expires_at_idx" ON "ap_user_api_socket_ticket" USING btree ("expires_at");--> statement-breakpoint
CREATE SEQUENCE "ap_realtime_transient_event_seq" AS bigint;--> statement-breakpoint
ALTER TABLE "ap_map_api_token" ADD CONSTRAINT "ap_map_api_token_rotated_from_token_id_ap_map_api_token_id_fk" FOREIGN KEY ("rotated_from_token_id") REFERENCES "public"."ap_map_api_token"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
INSERT INTO "ap_event_kind" ("kind", "category") VALUES ('api.sync_changed', 'access') ON CONFLICT ("kind") DO NOTHING;