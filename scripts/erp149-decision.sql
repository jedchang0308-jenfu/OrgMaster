WITH managed AS MATERIALIZED (
 SELECT m.*,encode(sha256(convert_to(lower(m.last_verified_primary_email),'UTF8')),'hex') owner_hash
 FROM orgmaster_core.managed_daily_identities m
 WHERE encode(sha256(convert_to(lower(m.last_verified_primary_email),'UTF8')),'hex')=ANY($1::text[])
), candidates AS MATERIALIZED (
 SELECT v.*,m.owner_hash,m.identity_record_id,m.directory_user_id,m.link_state,
   orgmaster_core.erp_admin_appointment_v1(v.principal_id,v.employee_id) proof
 FROM orgmaster_core.erp_visible_grants_v1() v
 JOIN managed m ON m.employee_id=v.employee_id
 WHERE 'ERP_ADMINISTRATOR'=ANY(v.role_codes) AND (SELECT count(*) FROM managed)=2
 AND v.principal_issuer='https://securetoken.google.com/jenfu-platform-prod'
 AND encode(sha256(convert_to(lower(m.last_verified_primary_email)||chr(31)||v.principal_issuer||
    chr(31)||v.principal_subject||chr(31)||m.directory_user_id,'UTF8')),'hex')
      =($2::text[])[array_position($1::text[],m.owner_hash)]
 AND (
   (m.link_state='active' AND m.principal_id=v.principal_id
    AND m.auth_issuer=v.principal_issuer AND m.auth_subject=v.principal_subject)
   OR
   (m.link_state='directory_linked_pending_auth' AND m.auth_issuer IS NULL AND m.auth_subject IS NULL
    AND EXISTS (SELECT FROM orgmaster_core.managed_identity_observations o
     WHERE o.identity_record_id=m.identity_record_id AND o.directory_state='present'
     AND lower(o.primary_email)=lower(m.last_verified_primary_email))
    AND EXISTS (SELECT FROM orgmaster_core.principal_subjects_v2 g
     WHERE g.principal_id=v.principal_id AND g.principal_issuer=v.principal_issuer
     AND g.principal_subject=v.principal_subject AND (g.employee_id IS NULL OR g.employee_id=v.employee_id))
    AND (SELECT count(*) FROM orgmaster_contract.v_active_principal_accounts_v1 a
     WHERE a.principal_issuer=v.principal_issuer AND a.principal_subject=v.principal_subject)=1
    AND EXISTS (SELECT FROM orgmaster_contract.v_active_principal_accounts_v1 a
     WHERE a.principal_issuer=v.principal_issuer AND a.principal_subject=v.principal_subject
     AND a.employee_status='active' AND a.principal_id=v.principal_id AND a.employee_id=m.employee_id))
 )
)
SELECT c.*,proof::text exact_proof,
 encode(sha256(convert_to(jsonb_build_array(owner_hash,identity_record_id,directory_user_id,link_state,principal_id,employee_id,principal_issuer,
   principal_subject,assignment_version,proof)::text,'UTF8')),'hex') binding
 FROM candidates c WHERE owner_hash=ANY($1::text[]) ORDER BY array_position($1::text[],owner_hash)
