ALTER TYPE "public"."api_scope" ADD VALUE IF NOT EXISTS 'connections_write' BEFORE 'pilots';--> statement-breakpoint
ALTER TYPE "public"."api_scope" ADD VALUE IF NOT EXISTS 'systems_write' BEFORE 'pilots';--> statement-breakpoint
ALTER TYPE "public"."api_scope" ADD VALUE IF NOT EXISTS 'notes_write' BEFORE 'mass_log';--> statement-breakpoint
ALTER TYPE "public"."api_scope" ADD VALUE IF NOT EXISTS 'structures';--> statement-breakpoint
ALTER TYPE "public"."api_scope" ADD VALUE IF NOT EXISTS 'structures_write';