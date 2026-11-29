-- `ap_character.auto_track_new_maps_since`: when "Track on new maps" last went
-- false -> true (null if never turned off). `seedTrackingForGainedAccess` skips
-- seed markers older than it, so opting back in only reaches maps opened afterwards.
--
-- Rollback: src/db/migrations/0076_auto_track_new_maps_since.rollback.sql.

ALTER TABLE "ap_character" ADD COLUMN "auto_track_new_maps_since" timestamp with time zone;
