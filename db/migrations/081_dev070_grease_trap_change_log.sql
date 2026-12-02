-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: authenticated grease-trap appointment change log
-- compatibility: additive
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
CREATE FUNCTION orgmaster_core.read_grease_trap_changes_v1(p_actor jsonb,p_cursor integer DEFAULT 0) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE changes jsonb;
BEGIN
 PERFORM orgmaster_core.manage_grease_trap_qualification_v1(p_actor,NULL);
 SELECT coalesce(jsonb_agg(jsonb_build_object(
   'id',command.command_id,'occurredAt',command.created_at,
   'action',CASE WHEN command.request->>'status'='retired' THEN '撤銷' ELSE '設定' END,
   'applicationId','grease-trap','roleName',CASE WHEN command.request->>'assignmentRole'='administrator' THEN '管理員' ELSE '使用者' END,
   'employeeId',command.request->>'employeeId','employeeName',target.employee_name,
   'actorPrincipalId',command.actor_id,'actorName',actor.employee_name,
   'reason',command.request->>'reason','validFrom',command.request->>'validFrom','validTo',command.request->>'validUntil'
 ) ORDER BY command.created_at DESC,command.command_id),'[]') INTO changes
 FROM (SELECT * FROM orgmaster_core.grease_trap_commands_v1 ORDER BY created_at DESC,command_id LIMIT 101 OFFSET greatest(p_cursor,0)) command
 LEFT JOIN orgmaster_contract.v_principal_display_profiles_v1 actor ON actor.principal_id=command.actor_id
 LEFT JOIN orgmaster_contract.v_principal_display_profiles_v1 target ON target.principal_id=command.request->>'principalId'
   AND target.employee_id=command.request->>'employeeId';
 RETURN jsonb_build_object('contractVersion','orgmaster.grease-trap-changes.v1',
   'items',(SELECT coalesce(jsonb_agg(value ORDER BY ord),'[]') FROM jsonb_array_elements(changes) WITH ORDINALITY item(value,ord) WHERE ord<=100),
   'nextCursor',CASE WHEN jsonb_array_length(changes)>100 THEN (greatest(p_cursor,0)+100)::text END);
END; $$;
REVOKE ALL ON FUNCTION orgmaster_core.read_grease_trap_changes_v1(jsonb,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION orgmaster_core.read_grease_trap_changes_v1(jsonb,integer) TO jenfu_orgmaster_runtime;
COMMIT;
