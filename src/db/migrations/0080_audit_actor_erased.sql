-- `ap_map_event.actor_erased` tells the event of a pilot whose character was
-- deleted since from an automated one: both have a NULL `character_id`. A trigger
-- sets it when the foreign key clears the id, in the same update, so it holds for
-- every event that still names its pilot when this migration runs. Events cleared
-- before then stay unmarked, as nothing tells them apart any more.
--
-- The trigger is declared on the partitioned parent, so every existing and future
-- monthly partition gets it. The constant default rewrites no rows.
--
-- Rollback: src/db/migrations/0080_audit_actor_erased.rollback.sql.

ALTER TABLE "ap_map_event" ADD COLUMN "actor_erased" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE FUNCTION "fn_map_event_actor_erased"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	NEW.actor_erased := true;
	RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER "tg_map_event_actor_erased"
	BEFORE UPDATE OF "character_id" ON "ap_map_event"
	FOR EACH ROW WHEN (OLD.character_id IS NOT NULL AND NEW.character_id IS NULL)
	EXECUTE FUNCTION "fn_map_event_actor_erased"();
