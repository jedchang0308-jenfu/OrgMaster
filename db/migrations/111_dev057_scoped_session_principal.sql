-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: additive canonical session-principal pair reader; existing v2 tuple retained
-- compatibility: backward-compatible
-- governance-review: DEV-057
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

-- 104 already clones the exact canonical application/root projections with
-- only their candidate grant array scoped to one Principal. Reuse those private
-- readers; their ordinary Portal PDM/FMS projections are not used here.
-- The source equivalence is exercised by the existing native contract QC.
DO $scoped_sources$
DECLARE body text; relation text; helper text; expected integer;
BEGIN
 IF to_regprocedure('orgmaster_core.read_portal_application_admin_for_principal_v1(text)') IS NULL
   OR to_regprocedure('orgmaster_core.read_portal_root_for_principal_v1(text)') IS NULL THEN
  RAISE EXCEPTION 'SESSION_ADMIN_SOURCE_PREDECESSOR_DRIFT'; END IF;
 SELECT prosrc INTO STRICT body FROM pg_proc
 WHERE oid='orgmaster_contract.read_orgmaster_session_principals_administration_v1()'::regprocedure
   AND prolang=(SELECT oid FROM pg_language WHERE lanname='sql') AND prosecdef;
 FOR relation,helper,expected IN SELECT * FROM (VALUES
  ('orgmaster_contract.v_active_principal_mappings_v1','orgmaster_core.read_employee_mappings_at_v1(p_principal,CURRENT_TIMESTAMP,false)',3),
  ('orgmaster_contract.v_application_administrator_grants_v1','orgmaster_core.read_portal_application_admin_for_principal_v1(p_principal)',1),
  ('orgmaster_contract.v_platform_administrator_grants_v1','orgmaster_core.read_portal_root_for_principal_v1(p_principal)',1)
 ) item(original_name,scoped_source,occurrences) LOOP
  IF cardinality(string_to_array(body,relation))<>expected+1 THEN
   RAISE EXCEPTION 'SESSION_PRINCIPAL_SOURCE_PREDECESSOR_DRIFT'; END IF;
  body:=replace(body,relation,helper);
 END LOOP;
 EXECUTE format('CREATE FUNCTION orgmaster_core.read_session_principals_for_principal_v1(p_principal text)
   RETURNS SETOF orgmaster_contract.v_orgmaster_session_principals_v2 LANGUAGE sql STABLE STRICT SECURITY DEFINER
   SET search_path=pg_catalog AS %L',body);
 REVOKE ALL ON FUNCTION orgmaster_core.read_session_principals_for_principal_v1(text) FROM PUBLIC;
END;
$scoped_sources$;

CREATE FUNCTION orgmaster_contract.read_orgmaster_session_principals_for_identity_v1(p_issuer text,p_subject text)
RETURNS SETOF orgmaster_contract.v_orgmaster_session_principals_v2
LANGUAGE plpgsql STABLE STRICT SECURITY DEFINER SET search_path=pg_catalog AS $identity$
DECLARE publication jsonb; candidate_principals text[];
BEGIN
 -- Keep the original public dependency boundary even though the expensive
 -- eligibility evaluation below uses private point sources. LIMIT 0 checks
 -- relation existence and SELECT privilege without evaluating all Principals.
 PERFORM 1 FROM orgmaster_contract.v_orgmaster_session_principals_v2 LIMIT 0;
 PERFORM 1 FROM orgmaster_contract.v_active_principal_mappings_v1 LIMIT 0;
 PERFORM 1 FROM orgmaster_contract.v_application_administrator_grants_v1 LIMIT 0;
 PERFORM 1 FROM orgmaster_contract.v_platform_administrator_grants_v1 LIMIT 0;
 publication:=orgmaster_core.read_administration_publication_v1();
 -- This is a candidate SUPERSET, never an admission decision. In particular,
 -- preserve legacy policy-only identities without requiring a typed owner.
 -- Do not prefilter by the broker's claimed Principal: all Principals sharing
 -- this exact provider pair must remain visible to the caller's ambiguity test.
 WITH candidates AS MATERIALIZED (
  SELECT pair.principal_id FROM orgmaster_core.principal_subjects_v2 pair
   WHERE pair.principal_issuer=p_issuer AND pair.principal_subject=p_subject
  UNION
  SELECT identity.principal_id FROM orgmaster_core.managed_daily_identities identity
   WHERE identity.auth_issuer=p_issuer AND identity.auth_subject=p_subject
  UNION
  SELECT link->>'principalId' FROM jsonb_path_query(COALESCE(publication#>'{policy,identityLinks}','[]'::jsonb),
    '$[*] ? (@.issuer == $issuer && @.subject == $subject)',
    jsonb_build_object('issuer',p_issuer,'subject',p_subject)) link
 ), valid_candidates AS (
  SELECT principal_id FROM candidates WHERE principal_id IS NOT NULL AND principal_id<>''
 )
 SELECT array_agg(principal_id) INTO candidate_principals FROM valid_candidates;
 IF COALESCE(cardinality(candidate_principals),0)=0 THEN
  -- Preserve canonical dependency-error precedence for unknown/empty pairs.
  -- A candidate miss is not proof that every required source is available.
  -- Known identities stay on the scoped path below.
  RETURN QUERY SELECT account.* FROM orgmaster_contract.v_orgmaster_session_principals_v2 account
   WHERE account.principal_issuer=p_issuer AND account.principal_subject=p_subject;
  RETURN;
 END IF;
 RETURN QUERY SELECT admitted.* FROM unnest(candidate_principals) target(principal_id)
 CROSS JOIN LATERAL orgmaster_core.read_session_principals_for_principal_v1(target.principal_id) admitted
 WHERE admitted.principal_issuer=p_issuer AND admitted.principal_subject=p_subject;
END;
$identity$;
REVOKE ALL ON FUNCTION orgmaster_contract.read_orgmaster_session_principals_for_identity_v1(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_contract.read_orgmaster_session_principals_for_identity_v1(text,text) TO jenfu_orgmaster_runtime;

-- Retain the event lock/upsert, completed receipt and issued-at publication
-- fence byte-for-byte. Only replace the canonical source in its EXISTING branch.
DO $callers$
DECLARE body text; prior constant text:='orgmaster_contract.v_orgmaster_session_principals_v2';
BEGIN
 body:=pg_get_functiondef('orgmaster_core.admit_session_after_administration_v1()'::regprocedure);
 IF cardinality(string_to_array(body,prior))<>2 THEN RAISE EXCEPTION 'SESSION_ISSUANCE_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(body,prior,'orgmaster_contract.read_orgmaster_session_principals_for_identity_v1(NEW.identity_issuer,NEW.identity_subject)');
 body:=pg_get_functiondef('orgmaster_core.read_session_admission_snapshot_v1(uuid)'::regprocedure);
 IF cardinality(string_to_array(body,prior))<>2 THEN RAISE EXCEPTION 'SESSION_SNAPSHOT_PREDECESSOR_DRIFT'; END IF;
 EXECUTE replace(body,prior,'orgmaster_contract.read_orgmaster_session_principals_for_identity_v1(session_row.identity_issuer,session_row.identity_subject)');
END;
$callers$;
COMMIT;
