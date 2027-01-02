-- Keys `universe_activity_grid` by solar system alone. Grids of systems are kept;
-- any other row goes, and so does one whose system is not in `universe_system`.
--
-- Rollback: src/db/migrations/0084_activity_grid_system.rollback.sql.

DELETE FROM "universe_activity_grid" WHERE "entity_type" <> 'system' OR "entity_id" NOT IN (SELECT "id" FROM "universe_system");--> statement-breakpoint
ALTER TABLE "universe_activity_grid" DROP CONSTRAINT "universe_activity_grid_entity_type_entity_id_pk";--> statement-breakpoint
ALTER TABLE "universe_activity_grid" DROP COLUMN "entity_type";--> statement-breakpoint
ALTER TABLE "universe_activity_grid" RENAME COLUMN "entity_id" TO "system_id";--> statement-breakpoint
ALTER TABLE "universe_activity_grid" ALTER COLUMN "system_id" SET DATA TYPE integer;--> statement-breakpoint
ALTER TABLE "universe_activity_grid" ADD PRIMARY KEY ("system_id");--> statement-breakpoint
ALTER TABLE "universe_activity_grid" ADD CONSTRAINT "universe_activity_grid_system_id_universe_system_id_fk" FOREIGN KEY ("system_id") REFERENCES "public"."universe_system"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
DROP TYPE "public"."activity_grid_entity";
