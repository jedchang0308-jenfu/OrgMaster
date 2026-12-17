-- Same role code, new appointment: both accounts must lose their prior session.
CREATE TRIGGER capture_appointment BEFORE UPDATE ON orgmaster_contract.v_application_administrator_effective_grants_v2
 FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.capture_erp_publication_v1();
CREATE TRIGGER queue_appointment AFTER UPDATE ON orgmaster_contract.v_application_administrator_effective_grants_v2
 FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.queue_erp_publication_v1();
BEGIN;
UPDATE orgmaster_contract.v_application_administrator_effective_grants_v2 SET grant_id=gen_random_uuid();
SET CONSTRAINTS ALL IMMEDIATE;
DO $$ BEGIN
 ASSERT (SELECT count(*)=4 FROM orgmaster_core.events);
 ASSERT NOT EXISTS(SELECT FROM orgmaster_core.events WHERE who='other');
END $$;
ROLLBACK;
CREATE TRIGGER capture_test BEFORE UPDATE ON orgmaster_contract.v_active_principal_accounts_v1
 FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.capture_erp_publication_v1();
CREATE TRIGGER queue_test AFTER UPDATE ON orgmaster_contract.v_active_principal_accounts_v1
 FOR EACH STATEMENT EXECUTE FUNCTION orgmaster_core.queue_erp_publication_v1();
UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET role_codes='{ERP_APPLICANT}' WHERE principal_id='alias';
DO $$
BEGIN
 ASSERT (SELECT count(*)=4 FROM orgmaster_core.events);
 ASSERT (SELECT count(*)=2 FROM orgmaster_core.erp_assignment_versions_v1 WHERE principal_id IN ('alias','p') AND revision=43);
 ASSERT NOT EXISTS(SELECT FROM orgmaster_core.events WHERE who='other');
 BEGIN
  PERFORM set_config('test.mismatch','yes',true);
  UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET employee_status='inactive' WHERE principal_id='alias';
  SET CONSTRAINTS ALL IMMEDIATE;
  RAISE EXCEPTION 'expected mismatch';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM<>'ERP assignment publication receipt did not match' THEN RAISE; END IF;
 END;
 ASSERT (SELECT employee_status='active' FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id='alias');
 ASSERT (SELECT count(*)=4 FROM orgmaster_core.events);
 ASSERT (SELECT max(revision)=43 FROM orgmaster_core.erp_assignment_versions_v1);
END $$;
-- Run after the first successful family change. Both failures must abort all effects.
DO $test$
DECLARE mode text;
BEGIN
 FOREACH mode IN ARRAY ARRAY['error','mismatch'] LOOP
  BEGIN
   PERFORM set_config('test.prepare',mode,true);
   UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET employee_status='inactive' WHERE principal_id='alias';
   SET CONSTRAINTS ALL IMMEDIATE;
   RAISE EXCEPTION 'expected prepare failure';
  EXCEPTION WHEN raise_exception THEN
   IF SQLERRM IS DISTINCT FROM (CASE mode WHEN 'error' THEN 'prepare unavailable'
     ELSE 'ERP assignment prepare receipt did not match' END) THEN RAISE; END IF;
  END;
  ASSERT (SELECT employee_status='active' FROM orgmaster_contract.v_active_principal_accounts_v1 WHERE principal_id='alias');
  ASSERT (SELECT count(*)=4 FROM orgmaster_core.events);
  ASSERT (SELECT count(*)=2 FROM orgmaster_core.erp_assignment_versions_v1 WHERE revision=43);
 END LOOP;
END $test$;
BEGIN;
-- Starting with both accounts active, withdraw the administrator alone.
UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET employee_status='inactive' WHERE principal_id='p';
SET CONSTRAINTS ALL IMMEDIATE;
DO $$ BEGIN
 ASSERT (SELECT count(*)=2 FROM orgmaster_core.erp_assignment_versions_v1 WHERE principal_id IN ('alias','p') AND revision=44);
 ASSERT (SELECT count(*)=8 FROM orgmaster_core.events);
 ASSERT NOT EXISTS(SELECT FROM orgmaster_core.events WHERE who='other');
END $$;
ROLLBACK;
UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET employee_status='inactive' WHERE principal_id='alias';
DO $$ BEGIN
 ASSERT (SELECT count(*)=2 FROM orgmaster_core.erp_assignment_versions_v1 WHERE revision=44);
 ASSERT (SELECT count(*)=8 FROM orgmaster_core.events);
END $$;
