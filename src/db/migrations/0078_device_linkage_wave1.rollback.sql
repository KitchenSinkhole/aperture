ALTER TABLE "ap_user_api_device" DROP COLUMN IF EXISTS "multiple_maps";
--> statement-breakpoint
ALTER TABLE "ap_map_api_token" DROP COLUMN IF EXISTS "client";