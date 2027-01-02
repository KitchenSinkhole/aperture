-- Where each stargate stands in its system, in metres, as a killmail's position is.
-- Empty until the next SDE ingest; `sde-refresh` runs one by itself while no gate
-- has a position.
--
-- Rollback: src/db/migrations/0083_stargate_position.rollback.sql.

ALTER TABLE "universe_stargate_edge" ADD COLUMN "x" double precision;--> statement-breakpoint
ALTER TABLE "universe_stargate_edge" ADD COLUMN "y" double precision;--> statement-breakpoint
ALTER TABLE "universe_stargate_edge" ADD COLUMN "z" double precision;
