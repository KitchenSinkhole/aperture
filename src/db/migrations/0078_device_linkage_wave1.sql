ALTER TABLE "ap_map_api_token" ADD COLUMN "client" text;--> statement-breakpoint
ALTER TABLE "ap_user_api_device" ADD COLUMN "multiple_maps" boolean DEFAULT false NOT NULL;