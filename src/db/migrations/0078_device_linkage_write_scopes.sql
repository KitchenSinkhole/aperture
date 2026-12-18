ALTER TYPE "public"."api_scope" ADD VALUE 'connections_write' BEFORE 'pilots';--> statement-breakpoint
ALTER TYPE "public"."api_scope" ADD VALUE 'systems_write' BEFORE 'pilots';--> statement-breakpoint
ALTER TYPE "public"."api_scope" ADD VALUE 'notes_write' BEFORE 'mass_log';--> statement-breakpoint
ALTER TYPE "public"."api_scope" ADD VALUE 'structures';--> statement-breakpoint
ALTER TYPE "public"."api_scope" ADD VALUE 'structures_write';