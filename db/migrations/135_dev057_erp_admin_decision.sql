-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core
-- contract-impact: private ERP R3.2 decision application and readback
-- compatibility: backward-compatible
-- governance-review: DEV-057 / DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- Invoker only. The trusted owner supplies the reviewed decision, not a
-- runtime request. A read-only retry must never insert a missing decision.
CREATE FUNCTION orgmaster_core.apply_erp_admin_decision_v1(
 decision uuid, principal text, employee text, revision bigint,
 definition text, appointment_proof jsonb, apply_new boolean
) RETURNS text LANGUAGE plpgsql SECURITY INVOKER
 SET search_path=pg_catalog,pg_temp AS $body$
DECLARE
 old_row orgmaster_core.erp_admin_ratification_v1%ROWTYPE;
 effective jsonb;
BEGIN
 IF decision IS NULL OR principal IS NULL OR employee IS NULL OR revision IS NULL
    OR revision<1 OR apply_new IS NULL OR appointment_proof IS NULL
    OR definition IS DISTINCT FROM 'f9b12716df4c54c15fc11d1807d596e7dd4196a247701f79218d65bdf594b082'
 THEN RAISE EXCEPTION 'ERP_DECISION_INVALID'; END IF;
 IF apply_new THEN
   PERFORM pg_advisory_xact_lock(hashtext('erp-r32-decision'),hashtext(decision::text));
 END IF;
 SELECT * INTO old_row FROM orgmaster_core.erp_admin_ratification_v1 WHERE decision_id=decision;
 IF FOUND THEN
   IF (old_row.principal_id,old_row.employee_id,old_row.assignment_version,
       old_row.definition_sha256,old_row.appointment)
     IS DISTINCT FROM (principal,employee,revision,definition,appointment_proof)
   THEN RAISE EXCEPTION 'ERP_DECISION_CONFLICT'; END IF;
   -- Historical recording is not proof of a current entitlement.
   RETURN 'RECORDED';
 END IF;
 IF NOT apply_new THEN RETURN 'NOT_FOUND'; END IF;
 effective:=orgmaster_core.erp_admin_appointment_v1(principal,employee);
 IF effective IS NULL OR effective IS DISTINCT FROM appointment_proof
    OR effective->>1 IS DISTINCT FROM '8c64585572da7c57a55d52afd94714a1a43f2549a5c8bf18fa35f6128e64c723'
 THEN RAISE EXCEPTION 'ERP_APPROVAL_STALE'; END IF;
 -- 133 rechecks the live version. Never upsert, replace or extend a decision.
 INSERT INTO orgmaster_core.erp_admin_ratification_v1
   (principal_id,employee_id,assignment_version,definition_sha256,decision_id,valid_from,valid_until,appointment)
 VALUES(principal,employee,revision,definition,decision,CURRENT_TIMESTAMP,
   to_timestamp((effective->>3)::double precision),effective);
 RETURN 'APPLIED';
END $body$;
REVOKE ALL ON FUNCTION orgmaster_core.apply_erp_admin_decision_v1(uuid,text,text,bigint,text,jsonb,boolean)
 FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_erp_runtime,jenfu_erp_authority_reader;
COMMIT;
