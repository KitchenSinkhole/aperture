-- Rollback of 0082_pvp_heatmaps.sql. The cached grids and the stargate positions are
-- lost; zKillboard and an SDE ingest bring them back.

ALTER TABLE "universe_stargate_edge" DROP COLUMN "z";--> statement-breakpoint
ALTER TABLE "universe_stargate_edge" DROP COLUMN "y";--> statement-breakpoint
ALTER TABLE "universe_stargate_edge" DROP COLUMN "x";--> statement-breakpoint
DROP TABLE "universe_activity_grid";
