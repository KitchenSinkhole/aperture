-- Rollback of 0084_activity_grid_system.sql. The grids of systems are kept; the rows
-- the migration deleted are not brought back.

CREATE TYPE "public"."activity_grid_entity" AS ENUM('system', 'corporation');--> statement-breakpoint
ALTER TABLE "universe_activity_grid" DROP CONSTRAINT "universe_activity_grid_system_id_universe_system_id_fk";--> statement-breakpoint
ALTER TABLE "universe_activity_grid" DROP CONSTRAINT "universe_activity_grid_pkey";--> statement-breakpoint
ALTER TABLE "universe_activity_grid" ALTER COLUMN "system_id" SET DATA TYPE bigint;--> statement-breakpoint
ALTER TABLE "universe_activity_grid" RENAME COLUMN "system_id" TO "entity_id";--> statement-breakpoint
ALTER TABLE "universe_activity_grid" ADD COLUMN "entity_type" "activity_grid_entity" DEFAULT 'system' NOT NULL;--> statement-breakpoint
ALTER TABLE "universe_activity_grid" ALTER COLUMN "entity_type" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "universe_activity_grid" ADD CONSTRAINT "universe_activity_grid_entity_type_entity_id_pk" PRIMARY KEY("entity_type","entity_id");
