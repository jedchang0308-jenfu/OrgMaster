-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: additive administrator directory and optional role on grease-trap commands
-- compatibility: additive
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

ALTER TABLE orgmaster_core.grease_trap_qualifications_v1
 ADD COLUMN assignment_role text NOT NULL DEFAULT 'user' CHECK (assignment_role IN ('user','administrator')),
 DROP CONSTRAINT grease_trap_qualifications_v1_pkey,
 ADD PRIMARY KEY (principal_id,assignment_role);

CREATE VIEW orgmaster_core.v_grease_trap_effective_roles_v1 WITH(security_barrier=true) AS
WITH publication AS (
 SELECT orgmaster_core.read_administration_publication_v1() AS payload
), link_limits AS (
 SELECT link->>'principalId' AS principal_id,min((link->>'validTo')::timestamptz) AS valid_until
 FROM publication CROSS JOIN LATERAL jsonb_array_elements(COALESCE(payload#>'{policy,identityLinks}','[]')) link
 WHERE link->>'status'='active' AND (link->>'validFrom')::timestamptz<=CURRENT_TIMESTAMP
 AND (link->>'validTo' IS NULL OR (link->>'validTo')::timestamptz>CURRENT_TIMESTAMP)
 GROUP BY link->>'principalId'
), accounts AS (
 SELECT principal_id,min(employee_id) AS employee_id,
 jsonb_agg(jsonb_build_array(principal_issuer,principal_subject,account_type) ORDER BY principal_issuer,principal_subject) AS identities
 FROM orgmaster_contract.v_active_principal_accounts_v1
 WHERE account_type IN('human_personal','human_privileged') AND employee_status='active'
 GROUP BY principal_id HAVING count(DISTINCT employee_id)=1
)
SELECT qualification.assignment_role,qualification.principal_id,qualification.employee_id,qualification.assignment_version,
 LEAST(qualification.valid_until,limits.valid_until) AS valid_until,account.identities
FROM orgmaster_core.grease_trap_qualifications_v1 qualification
JOIN accounts account USING(principal_id,employee_id)
LEFT JOIN link_limits limits USING(principal_id)
WHERE qualification.status='active' AND qualification.valid_from<=CURRENT_TIMESTAMP
 AND (qualification.valid_until IS NULL OR qualification.valid_until>CURRENT_TIMESTAMP);

-- A person with both appointments can use the application until the last one ends.
CREATE OR REPLACE VIEW orgmaster_core.v_grease_trap_effective_grants_v1 WITH(security_barrier=true) AS
 SELECT principal_id,employee_id,max(assignment_version) AS assignment_version,
 CASE WHEN count(valid_until)=count(*) THEN max(valid_until) END AS valid_until,identities
 FROM orgmaster_core.v_grease_trap_effective_roles_v1 GROUP BY principal_id,employee_id,identities;

CREATE FUNCTION orgmaster_core.grease_trap_role_directory_v1(p_role text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH accounts AS (
  SELECT principal_id,min(employee_id) AS employee_id FROM orgmaster_contract.v_active_principal_accounts_v1
  WHERE account_type IN('human_personal','human_privileged') AND employee_status='active'
  GROUP BY principal_id HAVING count(DISTINCT employee_id)=1
 ), targets AS (
  SELECT principal_id,employee_id FROM accounts
  UNION SELECT principal_id,employee_id FROM orgmaster_core.grease_trap_qualifications_v1 WHERE assignment_role=p_role
 ) SELECT COALESCE(jsonb_agg(jsonb_build_object(
  'principalId',target.principal_id,'employeeId',target.employee_id,'displayName',COALESCE(display.employee_name,target.employee_id),
  'identityActive',account.principal_id IS NOT NULL,'eligible',effective.principal_id IS NOT NULL,
  'status',COALESCE(qualification.status,'unassigned'),'revision',COALESCE(qualification.assignment_version,0)::text,
  'validFrom',qualification.valid_from,'validUntil',qualification.valid_until
 ) ORDER BY COALESCE(display.employee_name,target.employee_id),target.principal_id),'[]'::jsonb)
 FROM targets target LEFT JOIN accounts account USING(principal_id,employee_id)
 LEFT JOIN orgmaster_core.grease_trap_qualifications_v1 qualification ON qualification.principal_id=target.principal_id AND qualification.employee_id=target.employee_id AND qualification.assignment_role=p_role
 LEFT JOIN orgmaster_core.v_grease_trap_effective_roles_v1 effective ON effective.principal_id=target.principal_id AND effective.employee_id=target.employee_id AND effective.assignment_role=p_role
 LEFT JOIN LATERAL(SELECT employee_name FROM orgmaster_contract.v_principal_display_profiles_v1 profile WHERE profile.principal_id=target.principal_id LIMIT 1) display ON true;
$$;

CREATE OR REPLACE FUNCTION orgmaster_core.grease_trap_qualification_directory_v1() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('contractVersion','orgmaster.grease-trap-qualifications.v1',
   'users',orgmaster_core.grease_trap_role_directory_v1('user'),
   'administrators',orgmaster_core.grease_trap_role_directory_v1('administrator'));
$$;

CREATE OR REPLACE FUNCTION orgmaster_core.manage_grease_trap_qualification_v1(p_actor jsonb,p_command jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE actor_id text:=p_actor->>'principalId'; prior orgmaster_core.grease_trap_commands_v1%ROWTYPE;
 current_row orgmaster_core.grease_trap_qualifications_v1%ROWTYPE; target_id text:=p_command->>'principalId';
 next_status text:=p_command->>'status'; next_from timestamptz; next_until timestamptz; result jsonb;
 assignment_role_name text:=COALESCE(p_command->>'assignmentRole','user'); is_root boolean;
BEGIN
 PERFORM 1 FROM orgmaster_core.persistence_authority WHERE singleton FOR SHARE;
 IF actor_id IS NULL OR actor_id='' THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END IF;
 BEGIN PERFORM orgmaster_core.assert_administration_session_v1(p_actor,actor_id,false);
 EXCEPTION WHEN NO_DATA_FOUND THEN RAISE EXCEPTION 'IDENTITY_CONTEXT_REQUIRED'; END;
 -- Serialize a delegated manager's authority with concurrent changes to that appointment.
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('grease-trap-qualification:'||actor_id,0));
 SELECT EXISTS(SELECT FROM orgmaster_contract.v_platform_administrator_grants_v1 WHERE principal_id=actor_id) INTO is_root;
 IF NOT is_root AND (assignment_role_name='administrator' OR NOT (
   EXISTS(SELECT FROM orgmaster_contract.v_application_administrator_grants_v1 WHERE principal_id=actor_id AND application_id='orgmaster')
   OR EXISTS(SELECT FROM orgmaster_core.v_grease_trap_effective_roles_v1 WHERE principal_id=actor_id AND assignment_role='administrator')
 )) THEN RAISE EXCEPTION 'GREASE_TRAP_ADMIN_REQUIRED'; END IF;
 IF assignment_role_name='administrator' AND p_command IS NOT NULL THEN
   PERFORM orgmaster_core.assert_administration_session_v1(p_actor,actor_id,true);
 END IF;
 IF p_command IS NULL THEN RETURN orgmaster_core.grease_trap_qualification_directory_v1() || jsonb_build_object('canAppointAdministrators',is_root); END IF;
 IF jsonb_typeof(p_command)<>'object' OR (SELECT count(*) FROM jsonb_object_keys(p_command - 'assignmentRole'))<>9
 OR (p_command ? 'assignmentRole' AND p_command->>'assignmentRole' IS DISTINCT FROM 'administrator')
 OR NOT p_command ?& ARRAY['commandId','principalId','employeeId','expectedRevision','status','validFrom','validUntil','reason','contractVersion']
 OR p_command->>'contractVersion' IS DISTINCT FROM 'orgmaster.grease-trap-command.v1'
 OR COALESCE(p_command->>'commandId','')!~'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$'
 OR target_id IS NULL OR target_id<>btrim(target_id) OR length(target_id) NOT BETWEEN 1 AND 255 OR target_id~'[[:cntrl:]]'
 OR COALESCE(p_command->>'employeeId','')='' OR COALESCE(p_command->>'expectedRevision','')!~'^[0-9]{1,18}$'
 OR next_status IS NULL OR next_status NOT IN('active','retired') OR length(btrim(COALESCE(p_command->>'reason',''))) NOT BETWEEN 1 AND 240
 THEN RAISE EXCEPTION 'GREASE_TRAP_REQUEST_INVALID'; END IF;
 BEGIN next_from:=(p_command->>'validFrom')::timestamptz; next_until:=(p_command->>'validUntil')::timestamptz;
 EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'GREASE_TRAP_REQUEST_INVALID'; END;
 IF next_from IS NULL OR NOT isfinite(next_from) OR next_until IS NOT NULL AND (NOT isfinite(next_until) OR next_until<=next_from) THEN RAISE EXCEPTION 'GREASE_TRAP_REQUEST_INVALID'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('grease-trap-command:'||(p_command->>'commandId'),0));
 SELECT * INTO prior FROM orgmaster_core.grease_trap_commands_v1 WHERE command_id=(p_command->>'commandId')::uuid;
 IF FOUND THEN
  IF prior.actor_id IS DISTINCT FROM actor_id OR prior.request IS DISTINCT FROM p_command THEN RAISE EXCEPTION 'GREASE_TRAP_CONFLICT'; END IF;
  RETURN orgmaster_core.grease_trap_qualification_directory_v1() || jsonb_build_object('canAppointAdministrators',is_root);
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('grease-trap-qualification:'||target_id,0));
 SELECT * INTO current_row FROM orgmaster_core.grease_trap_qualifications_v1 WHERE principal_id=target_id AND assignment_role=assignment_role_name FOR UPDATE;
 IF COALESCE(current_row.assignment_version,0)<>(p_command->>'expectedRevision')::bigint THEN RAISE EXCEPTION 'GREASE_TRAP_CONFLICT'; END IF;
 IF current_row.principal_id IS NOT NULL AND current_row.employee_id IS DISTINCT FROM p_command->>'employeeId' THEN RAISE EXCEPTION 'GREASE_TRAP_CONFLICT'; END IF;
 IF next_status='active' AND NOT EXISTS(SELECT 1 FROM orgmaster_contract.v_active_principal_accounts_v1 account
 WHERE account.principal_id=target_id AND account.employee_id=p_command->>'employeeId' AND account.account_type IN('human_personal','human_privileged') AND account.employee_status='active') THEN RAISE EXCEPTION 'GREASE_TRAP_TARGET_INACTIVE'; END IF;
 IF (current_row.status,current_row.valid_from,current_row.valid_until) IS DISTINCT FROM (next_status,next_from,next_until) THEN
  INSERT INTO orgmaster_core.grease_trap_qualifications_v1(assignment_role,principal_id,employee_id,status,assignment_version,valid_from,valid_until,updated_by,reason)
  VALUES(assignment_role_name,target_id,p_command->>'employeeId',next_status,COALESCE(current_row.assignment_version,0)+1,next_from,next_until,actor_id,btrim(p_command->>'reason'))
  ON CONFLICT(principal_id,assignment_role) DO UPDATE SET status=EXCLUDED.status,assignment_version=EXCLUDED.assignment_version,valid_from=EXCLUDED.valid_from,valid_until=EXCLUDED.valid_until,updated_by=EXCLUDED.updated_by,reason=EXCLUDED.reason,updated_at=clock_timestamp();
 END IF;
 result:=orgmaster_core.grease_trap_qualification_directory_v1() || jsonb_build_object('canAppointAdministrators',is_root);
 INSERT INTO orgmaster_core.grease_trap_commands_v1(command_id,actor_id,request,result) VALUES((p_command->>'commandId')::uuid,actor_id,p_command,result);
 RETURN result;
END; $$;
REVOKE ALL ON orgmaster_core.v_grease_trap_effective_roles_v1 FROM PUBLIC,jenfu_orgmaster_runtime,jenfu_platform_runtime;
REVOKE ALL ON FUNCTION orgmaster_core.grease_trap_role_directory_v1(text) FROM PUBLIC;
COMMIT;
