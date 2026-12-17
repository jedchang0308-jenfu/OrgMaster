-- Run inside a rollback so the following lifecycle fixture retains its state.
BEGIN;
SET LOCAL plpgsql.check_asserts=on;
SET LOCAL ROLE jenfu_orgmaster_migrator;
DO $test$
DECLARE
 id uuid:=gen_random_uuid();
 proof jsonb;
 digest text:='f9b12716df4c54c15fc11d1807d596e7dd4196a247701f79218d65bdf594b082';
 r text;
BEGIN
 FOREACH r IN ARRAY ARRAY['jenfu_orgmaster_runtime','jenfu_erp_runtime','jenfu_erp_authority_reader'] LOOP
   ASSERT NOT has_function_privilege(r,'orgmaster_core.apply_erp_admin_decision_v1(uuid,text,text,bigint,text,jsonb,boolean)','EXECUTE');
 END LOOP;
 proof:=orgmaster_core.erp_admin_appointment_v1('p','e');
 ASSERT orgmaster_core.apply_erp_admin_decision_v1(id,'p','e',45,digest,proof,false)='NOT_FOUND';
 BEGIN
  PERFORM orgmaster_core.apply_erp_admin_decision_v1(id,'p','e',45,digest,proof,true);
  RAISE EXCEPTION 'accepted wrong catalog';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='ERP_APPROVAL_STALE'; END;
 UPDATE orgmaster_contract.v_application_administrator_effective_grants_v2
 SET role_definition_hash='8c64585572da7c57a55d52afd94714a1a43f2549a5c8bf18fa35f6128e64c723', valid_until=now()+interval '2 hours';
 proof:=orgmaster_core.erp_admin_appointment_v1('p','e');
 BEGIN
  PERFORM orgmaster_core.apply_erp_admin_decision_v1(id,'p','e',46,digest,proof,true);
  RAISE EXCEPTION 'accepted stale version';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='ERP_APPROVAL_STALE'; END;
 BEGIN
  PERFORM orgmaster_core.apply_erp_admin_decision_v1(id,'p','e',45,repeat('b',64),proof,true);
  RAISE EXCEPTION 'accepted wrong definition';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='ERP_DECISION_INVALID'; END;
 ASSERT orgmaster_core.apply_erp_admin_decision_v1(id,'p','e',45,digest,proof,true)='APPLIED';
 ASSERT orgmaster_core.apply_erp_admin_decision_v1(id,'p','e',45,digest,proof,false)='RECORDED';
 ASSERT orgmaster_core.apply_erp_admin_decision_v1(id,'p','e',45,digest,proof,true)='RECORDED';
 ASSERT (SELECT count(*)=1 AND bool_and(valid_until=now()+interval '2 hours') FROM orgmaster_core.erp_admin_ratification_v1 WHERE decision_id=id);
 ASSERT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','s') WHERE erp_admin_grant->>'sha256'=digest);
 BEGIN
  PERFORM orgmaster_core.apply_erp_admin_decision_v1(id,'alias','e',45,digest,proof,true);
  RAISE EXCEPTION 'accepted alias';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='ERP_DECISION_CONFLICT'; END;
 UPDATE orgmaster_contract.v_application_administrator_effective_grants_v2 SET grant_id=gen_random_uuid();
 ASSERT orgmaster_core.apply_erp_admin_decision_v1(id,'p','e',45,digest,proof,false)='RECORDED';
 ASSERT NOT EXISTS(SELECT FROM orgmaster_contract.read_erp_session_authority_v2('p','e','i','s'));
END $test$;
ROLLBACK;
