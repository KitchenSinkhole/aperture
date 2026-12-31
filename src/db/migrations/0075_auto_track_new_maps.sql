-- `ap_character.auto_track_new_maps` (issue #299): whether the auto-seed paths
-- (`seedTrackingForMap`, `seedTrackingForGainedAccess`) add this character.
-- Defaults to true, so existing characters keep being auto-tracked.
--
-- Rollback: src/db/migrations/0075_auto_track_new_maps.rollback.sql.

ALTER TABLE "ap_character" ADD COLUMN "auto_track_new_maps" boolean DEFAULT true NOT NULL;
