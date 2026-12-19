WITH candidates AS MATERIALIZED (
 SELECT v.*,encode(sha256(convert_to(lower(m.last_verified_primary_email),'UTF8')),'hex') owner_hash,
   orgmaster_core.erp_admin_appointment_v1(v.principal_id,v.employee_id) proof
 FROM orgmaster_core.erp_visible_grants_v1() v
 JOIN orgmaster_core.managed_daily_identities m ON m.employee_id=v.employee_id AND m.principal_id=v.principal_id
   AND m.auth_issuer=v.principal_issuer AND m.auth_subject=v.principal_subject AND m.link_state='active'
 WHERE 'ERP_ADMINISTRATOR'=ANY(v.role_codes)
)
SELECT c.*,proof::text exact_proof,
 encode(sha256(convert_to(jsonb_build_array(owner_hash,principal_id,employee_id,principal_issuer,
   principal_subject,assignment_version,proof)::text,'UTF8')),'hex') binding
 FROM candidates c WHERE owner_hash=ANY($1::text[]) ORDER BY array_position($1::text[],owner_hash)
