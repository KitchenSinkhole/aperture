-- `universe_activity_grid` caches zKillboard's weekly kill grids for systems and
-- corporations: 168 hourly counts, Sunday 00:00 EVE first. A row with null `hours`
-- records that zKillboard has no grid for that entity.
--
-- Rollback: src/db/migrations/0082_activity_grid.rollback.sql.

CREATE TYPE "public"."activity_grid_entity" AS ENUM('system', 'corporation');--> statement-breakpoint
CREATE TABLE "universe_activity_grid" (
	"entity_type" "activity_grid_entity" NOT NULL,
	"entity_id" bigint NOT NULL,
	"hours" integer[],
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "universe_activity_grid_entity_type_entity_id_pk" PRIMARY KEY("entity_type","entity_id"),
	CONSTRAINT "universe_activity_grid_hours_chk" CHECK (cardinality("universe_activity_grid"."hours") = 168)
);
