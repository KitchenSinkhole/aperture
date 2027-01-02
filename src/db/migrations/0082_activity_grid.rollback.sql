-- Rollback of 0082_activity_grid.sql. The cached grids are lost; they can be
-- fetched from zKillboard again.

DROP TABLE "universe_activity_grid";--> statement-breakpoint
DROP TYPE "public"."activity_grid_entity";
