import { erpRoleVersion, erpExpenseRoles, legacyExpenses } from '../src/governance/erpExpenses'
import { currentPersistenceTransactionDatabase, usesCloudSqlPersistence, withPersistenceTransaction } from './orgmasterPersistenceRepository'

export async function erpCatalogState() {
  if (!usesCloudSqlPersistence()) return false
  return withPersistenceTransaction(async () => {
    const db = currentPersistenceTransactionDatabase()
    // Older owner releases still serve their other applications. New ERP writes require
    // its published catalog and the same-transaction publication/revocation hook.
    const { rows: [release] } = await db.query(`
      SELECT to_regclass('orgmaster_contract.v_erp_role_catalog_v1') IS NOT NULL
        AND EXISTS(SELECT 1 FROM pg_catalog.pg_trigger trigger_row
          JOIN pg_catalog.pg_class relation ON relation.oid = trigger_row.tgrelid
          JOIN pg_catalog.pg_namespace namespace ON namespace.oid = relation.relnamespace
          WHERE namespace.nspname = 'orgmaster_core' AND relation.relname = 'erp_publication_queued_v1'
            AND trigger_row.tgname = 'reconcile_erp_publication_v1'
            AND trigger_row.tgenabled IN ('O','A')) AS ready`)
    if (!release?.ready) return false
    const { rows } = await db.query(`
      SELECT application_id,catalog_version,stable_role_id,role_code,display_name
      FROM orgmaster_contract.v_erp_role_catalog_v1 ORDER BY stable_role_id`)
    const roles = rows.length === legacyExpenses.length ? legacyExpenses : erpExpenseRoles
    const valid = rows.length === roles.length && roles.every(role =>
      rows.some(row => row.application_id === 'erp-hcm' && row.catalog_version === erpRoleVersion(role.id)
        && row.stable_role_id === role.id && row.role_code === role.code && row.display_name === role.name))
    return valid ? { erpExpenseCatalogReady: true, erpOperationsReady: roles === erpExpenseRoles } : false
  })
}
export async function erpExpenseCatalogReady(roleId?: string) {
  const state = await erpCatalogState()
  return !!state && (state.erpOperationsReady ? erpExpenseRoles : legacyExpenses).some(role => role.id === roleId)
}
