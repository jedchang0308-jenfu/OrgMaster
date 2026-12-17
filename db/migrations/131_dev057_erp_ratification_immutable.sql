-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: prevent early ERP ratification withdrawal outside assignment publication
-- compatibility: backward-compatible
-- governance-review: DEV-057 / DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
-- An earlier expiry would strand sessions issued against the original boundary.
-- Revoke the underlying appointment via the 094 publication fence instead.
CREATE FUNCTION orgmaster_core.reject_erp_ratification_mutation_v1()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $guard$
BEGIN
 RAISE EXCEPTION USING ERRCODE='55000',
   MESSAGE='ERP ratification is immutable. Publish an assignment change instead.';
END;
$guard$;
REVOKE ALL ON FUNCTION orgmaster_core.reject_erp_ratification_mutation_v1() FROM PUBLIC;
CREATE TRIGGER erp_ratification_immutable_v1
 BEFORE UPDATE OR DELETE OR TRUNCATE ON orgmaster_core.erp_admin_ratification_v1
 FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.reject_erp_ratification_mutation_v1();
ALTER TABLE orgmaster_core.erp_admin_ratification_v1 ENABLE ALWAYS TRIGGER erp_ratification_immutable_v1;
COMMIT;
