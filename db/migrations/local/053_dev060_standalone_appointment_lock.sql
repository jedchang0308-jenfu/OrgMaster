-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: serialize local appointment changes with native session issuance
-- compatibility: additive local-only
-- governance-review: ORGMASTER/DEV-060
BEGIN;
DO $target$
BEGIN
 IF current_database() !~ '^jenfu_local_[a-z0-9_]+$' OR host(inet_server_addr()) IS DISTINCT FROM '127.0.0.1'
 OR NOT EXISTS(SELECT 1 FROM pg_database WHERE datname=current_database() AND shobj_description(oid,'pg_database') LIKE 'jenfu.local-principal-bootstrap.v1:%')
 THEN RAISE EXCEPTION 'LOCAL_SANDBOX_TARGET_REQUIRED'; END IF;
END $target$;
SET LOCAL ROLE jenfu_orgmaster_migrator;
CREATE OR REPLACE FUNCTION orgmaster_core.update_local_standalone_epoch() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('orgmaster-standalone:' || OLD.profile_id,0));
 IF NEW.profile_id<>OLD.profile_id THEN RAISE EXCEPTION 'LOCAL_IDENTITY_IMMUTABLE'; END IF;
 NEW.epoch:=OLD.epoch+1;
 RETURN NEW;
END $fn$;
COMMIT;
