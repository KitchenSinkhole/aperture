-- `universe_activity_grid` caches zKillboard's weekly kill grid of a solar system: 168
-- hourly counts, Sunday 00:00 EVE first. A row with null `hours` records that
-- zKillboard has no grid for that system.
--
-- `x`, `y` and `z` on `universe_stargate_edge` are where each stargate stands in its
-- system, in metres, as a killmail's position is. They are empty until the next SDE
-- ingest; `sde-refresh` runs one by itself while no gate has a position.
--
-- Rollback: src/db/migrations/0082_pvp_heatmaps.rollback.sql.

CREATE TABLE "universe_activity_grid" (
	"system_id" integer PRIMARY KEY NOT NULL,
	"hours" integer[],
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "universe_activity_grid_hours_chk" CHECK (cardinality("universe_activity_grid"."hours") = 168)
);
--> statement-breakpoint
ALTER TABLE "universe_stargate_edge" ADD COLUMN "x" double precision;--> statement-breakpoint
ALTER TABLE "universe_stargate_edge" ADD COLUMN "y" double precision;--> statement-breakpoint
ALTER TABLE "universe_stargate_edge" ADD COLUMN "z" double precision;--> statement-breakpoint
ALTER TABLE "universe_activity_grid" ADD CONSTRAINT "universe_activity_grid_system_id_universe_system_id_fk" FOREIGN KEY ("system_id") REFERENCES "public"."universe_system"("id") ON DELETE cascade ON UPDATE no action;
