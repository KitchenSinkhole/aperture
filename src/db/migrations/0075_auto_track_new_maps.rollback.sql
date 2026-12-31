-- Rollback of 0075_auto_track_new_maps.sql. Drops the setting; every character
-- returns to being auto-tracked.

ALTER TABLE "ap_character" DROP COLUMN IF EXISTS "auto_track_new_maps";
