-- Rollback of 0076_auto_track_new_maps_since.sql. Drops the opt-in timestamp; an
-- opted-back-in character is then re-tracked on every seeded map at its next access gain.

ALTER TABLE "ap_character" DROP COLUMN IF EXISTS "auto_track_new_maps_since";
