-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_core, orgmaster_contract
-- contract-impact: short circuit the absent confirmed-link branch in personal mapping lookups
-- compatibility: backward-compatible
-- governance-review: DEV-057 / JENFU DEV-007
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';

CREATE OR REPLACE FUNCTION orgmaster_core.read_employee_mapping_candidates_v1(
  p_principal text,p_at timestamptz,p_publication boolean DEFAULT false
) RETURNS TABLE(contract_version text,principal_issuer text,principal_subject text,
  principal_id text,employee_id text,employee_status text,mapping_version bigint,
  published_at timestamptz,relationship_source text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $candidates$
  WITH selected_links AS MATERIALIZED (
    SELECT * FROM orgmaster_core.projed_employee_links_v1 l WHERE l.status='active'
      AND (p_principal IS NULL OR l.principal_id=p_principal)
  )
  SELECT native.*, 'CENTRAL'::text
  FROM orgmaster_core.read_native_employee_mappings_at_v1(p_at,p_publication,p_principal) native
  WHERE p_principal IS NULL OR native.principal_id=p_principal
  UNION ALL
  SELECT 'organization.active-principal.v1'::text,pair.principal_issuer,pair.principal_subject,
    link.principal_id,link.employee_id,employee.employee_status,link.revision,
    link.updated_at,'CONFIRMED_LINK'::text
  FROM selected_links link
  JOIN orgmaster_core.principal_owners_v2 owner ON owner.principal_id=link.principal_id
    AND owner.principal_kind='personal' AND owner.account_type='human_personal'
  JOIN orgmaster_core.principal_subjects_v2 pair ON pair.principal_id=owner.principal_id
    AND pair.principal_kind='personal'
  JOIN orgmaster_core.v_current_workspace_employees_v1 employee
    ON employee.employee_id=link.employee_id AND employee.employee_status='active'
  JOIN orgmaster_core.managed_daily_identities identity
    ON identity.identity_record_id=link.identity_record_id AND identity.employee_id=link.employee_id
    AND identity.directory_user_id=link.google_subject
    AND identity.link_state IN ('directory_linked_pending_auth','active')
  JOIN orgmaster_core.managed_identity_observations observation
    ON observation.identity_record_id=identity.identity_record_id AND observation.directory_state='present'
  -- The one-time guard makes the joins below unnecessary for an unlinked Principal.
  WHERE EXISTS (SELECT FROM selected_links)
    AND EXISTS(SELECT FROM orgmaster_core.principal_subjects_v2 google
      WHERE google.principal_id=link.principal_id AND google.principal_issuer='https://accounts.google.com'
        AND google.principal_subject=link.google_subject)
    AND NOT EXISTS(SELECT FROM orgmaster_core.managed_identity_lifecycle_outbox pending
      WHERE pending.employee_id=link.employee_id AND pending.status<>'completed')
    AND (p_publication OR NOT EXISTS(
      SELECT FROM orgmaster_contract.v_principal_lifecycle_targets_v2 target
      JOIN orgmaster_core.principal_lifecycle_delivery_v2 delivery ON delivery.event_id=target.event_id::uuid
      WHERE target.principal_id=link.principal_id AND delivery.status<>'completed'
        AND orgmaster_core.lifecycle_blocks_application_v1(delivery.event_id,target.principal_id,NULL)));
$candidates$;
COMMIT;
