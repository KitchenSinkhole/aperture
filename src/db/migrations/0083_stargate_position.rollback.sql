-- Rollback of 0083_stargate_position.sql. The positions are lost; an SDE ingest
-- brings them back.

ALTER TABLE "universe_stargate_edge" DROP COLUMN "z";--> statement-breakpoint
ALTER TABLE "universe_stargate_edge" DROP COLUMN "y";--> statement-breakpoint
ALTER TABLE "universe_stargate_edge" DROP COLUMN "x";
