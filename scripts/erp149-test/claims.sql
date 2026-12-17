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
UPDATE orgmaster_contract.v_active_principal_accounts_v1 SET employee_status='inactive' WHERE principal_id='alias';
DO $$ BEGIN
 ASSERT (SELECT count(*)=2 FROM orgmaster_core.erp_assignment_versions_v1 WHERE revision=44);
 ASSERT (SELECT count(*)=8 FROM orgmaster_core.events);
END $$;
