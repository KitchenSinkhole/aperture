-- Rollback of 0081_route_allow_zarzakh.sql. Each account's opt-in is lost.
ALTER TABLE "ap_user" DROP COLUMN "route_allow_zarzakh";
