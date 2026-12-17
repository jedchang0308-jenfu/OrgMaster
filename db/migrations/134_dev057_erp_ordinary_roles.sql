-- DB-CHANGE
-- owner: orgmaster
-- schemas: orgmaster_contract
-- contract-impact: append explicit employee roles only after ERP consumer readiness
-- compatibility: backward-compatible
-- governance-review: DEV-057 / DEV-015
BEGIN;
SET LOCAL ROLE jenfu_orgmaster_migrator;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
CREATE OR REPLACE VIEW orgmaster_contract.v_erp_role_catalog_v1 WITH (security_barrier = true) AS
SELECT 'erp-hcm'::text AS application_id, 'erp-hcm.expenses.v1'::text AS catalog_version,
       role.stable_role_id, role.role_code, role.display_name
FROM (VALUES
  ('role-erp-applicant', 'ERP_APPLICANT', '員工請款'),
  ('role-erp-reviewer', 'ERP_REVIEWER', '管理部審核'),
  ('role-erp-finance', 'ERP_FINANCE', '財務收件')
) AS role(stable_role_id, role_code, display_name)
UNION ALL
SELECT 'erp-hcm'::text, 'erp-hcm.operations.v2'::text, role.stable_role_id, role.role_code, role.display_name
FROM (VALUES
  ('role-erp-rd','ERP_RD','RD'),
  ('role-erp-rd-lead','ERP_RD_LEAD','RD 主管'),
  ('role-erp-qa-qc','ERP_QA_QC','QA/QC'),
  ('role-erp-production','ERP_PRODUCTION','生產人員'),
  ('role-erp-production-planner','ERP_PRODUCTION_PLANNER','採購／生管'),
  ('role-erp-sales','ERP_SALES','業務人員'),
  ('role-erp-finance-staff','ERP_FINANCE_STAFF','財務人員'),
  ('role-erp-repair-requester','ERP_REPAIR_REQUESTER','報修填報'),
  ('role-erp-repair-handler','ERP_REPAIR_HANDLER','報修承辦'),
  ('role-erp-attendance-reporter','ERP_ATTENDANCE_REPORTER','出勤填報'),
  ('role-erp-attendance-manager','ERP_ATTENDANCE_MANAGER','出勤管理')
) AS role(stable_role_id,role_code,display_name);
COMMIT;
