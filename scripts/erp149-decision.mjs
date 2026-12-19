import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { assertRunnerTarget, metadataAccessToken } from './lib/dev012-production-migration-runner.mjs'
import { TARGET, databaseOptions } from './lib/orgmaster-production-database.mjs'

// Approval is bound to two existing ERP appointments. This runner cannot appoint anyone.
const owners = ['1a862900665a2ee596a426a5a842a79d5b661038ae34bb9840dfeba0abd1573b', 'e3477dba5ba8126eaacbedc5adb34cac6c5ff22afda0521b32f181ffb0e455a7']
const providerPairs = ["4d82aef1927c12604f063ea474f3dcabf0b99d7a53ca0756d908ceac4bef30db", "6cdd33bca043f58ef5cbfef1aa4c7aadd0354661e02bd8752018ebae7bd6b478"]
const job = 'orgmaster-prod-erp149-decision'
const digest = 'f9b12716df4c54c15fc11d1807d596e7dd4196a247701f79218d65bdf594b082'
const decisions = ['c816c45f-5091-4843-ae3c-971ec8c272a9','376d3233-1edc-4c02-a810-b96f121a7538']
const requireValid = ok => { if (!ok) throw Error('ERP_CONTROL_HOLD') }
let step = 'TARGET'
export function holdCode(error) {
  // Never log driver text, SQL, identity, binding or arguments.
  const code = ['42501','42703','42P01','42883','57014','28P01','40001','55P03','08006','ECONNREFUSED','ETIMEDOUT'].includes(error?.code) ? error.code : 'REJECTED'
  return 'ERP_CONTROL_HOLD_' + step + '_' + code
}
export async function verify(db, apply, expected) {
  step = 'CANDIDATES'
  const { rows } = await db.query(readFileSync(new URL('./erp149-decision.sql', import.meta.url),'utf8'),[owners,providerPairs])
  if (rows.length !== 2) {
    step = 'CARDINALITY'
    if (!apply) {
      const {rows:[state]} = await db.query(`WITH targets AS (
        SELECT * FROM orgmaster_core.managed_daily_identities
        WHERE encode(sha256(convert_to(lower(last_verified_primary_email),'UTF8')),'hex')=ANY($1::text[])
      )
      SELECT count(*)=2 AND count(DISTINCT lower(last_verified_primary_email))=2 AS pair,
        count(*) FILTER(WHERE link_state IN ('active','directory_linked_pending_auth'))=2 AS linked,
        count(*) FILTER(WHERE link_state='active' OR EXISTS(SELECT FROM orgmaster_core.managed_identity_observations o
          WHERE o.identity_record_id=t.identity_record_id AND o.directory_state='present'
          AND lower(o.primary_email)=lower(t.last_verified_primary_email)))=2 AS present,
        count(*) FILTER(WHERE EXISTS(SELECT FROM orgmaster_contract.v_active_principal_accounts_v1 a
          WHERE a.employee_id=t.employee_id AND a.principal_issuer='https://securetoken.google.com/jenfu-platform-prod'
          AND encode(sha256(convert_to(lower(t.last_verified_primary_email)||chr(31)||a.principal_issuer||
            chr(31)||a.principal_subject||chr(31)||t.directory_user_id,'UTF8')),'hex')=ANY($2::text[])))=2 AS active,
        count(*) FILTER(WHERE EXISTS(SELECT FROM orgmaster_core.erp_visible_grants_v1() a
          WHERE a.employee_id=t.employee_id AND 'ERP_ADMINISTRATOR'=ANY(a.role_codes)
          AND orgmaster_core.erp_admin_appointment_v1(a.principal_id,a.employee_id) IS NOT NULL))=2 AS appointed
      FROM targets t`,[owners,providerPairs])
      step = !state?.pair ? 'DIRECTORY' : !state.linked ? 'LINK' : state.present===false ? 'OBSERVATION' : !state.active ? 'ACCOUNT' :
        !state.appointed ? 'APPOINTMENT' : 'VISIBILITY'
    }
    requireValid(false)
  }
  step = 'PROOF'
  requireValid(rows.every((r,i) => r.owner_hash === owners[i] && r.proof &&
    r.proof[1] === '8c64585572da7c57a55d52afd94714a1a43f2549a5c8bf18fa35f6128e64c723'))
  step = 'DISTINCT'
  for (const key of ['principal_id','employee_id','principal_subject']) requireValid(rows[0][key] && rows[1][key] && rows[0][key] !== rows[1][key])
  const binding = rows.map(r => r.binding).join('')
  step = 'BINDING'
  if (expected) requireValid(expected === binding)
  const results = []
  for (const [i,r] of rows.entries()) {
    step = 'DECISION'
    const { rows:[{status}] } = await db.query('SELECT orgmaster_core.apply_erp_admin_decision_v1($1,$2,$3,$4,$5,$6,$7) AS status',
      [decisions[i],r.principal_id,r.employee_id,r.assignment_version,digest,r.exact_proof,apply])
    if (status !== 'NOT_FOUND') {
      step = 'READBACK'
      const check = await db.query(`SELECT 1 FROM orgmaster_contract.read_erp_session_authority_v2($1,$2,$3,$4)
        WHERE erp_admin_grant->>'sha256'=$5 AND erp_admin_grant->>'version'='erp-hcm.admin.0.149.r3.2'`,
        [r.principal_id,r.employee_id,r.principal_issuer,r.principal_subject,digest])
      requireValid(check.rowCount === 1)
    }
    results.push(status)
  }
  step = 'CONSISTENCY'
  requireValid(results[0] === results[1] && (apply ? results[0] === 'APPLIED' : ['RECORDED','NOT_FOUND'].includes(results[0])))
  return {binding,status:results[0],count:2,digest}
}
async function run() {
  const env = process.env
  assertRunnerTarget(env, {...TARGET,job})
  const [mode,binding] = process.argv.slice(2)
  const apply = mode === 'record'
  requireValid(env.CLOUD_RUN_TASK_ATTEMPT === '0' && env.CLOUD_RUN_TASK_COUNT === '1' &&
    (apply ? process.argv.length===4 && /^[0-9a-f]{128}$/.test(binding) : mode==='inspect' && process.argv.length===3))
  step = 'METADATA'
  const {default:pg} = await import('pg')
  const db = new pg.Client(databaseOptions(env, await metadataAccessToken(fetch)))
  step = 'CONNECT'
  await db.connect()
  step = 'TRANSACTION'
  try {
    await db.query(apply ? 'BEGIN ISOLATION LEVEL SERIALIZABLE' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    await db.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
    await db.query("SET LOCAL lock_timeout='3s'")
    const result = await verify(db,apply,binding)
    step = 'COMMIT'
    await db.query('COMMIT')
    console.log(JSON.stringify(result))
  } finally { await db.end() }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) run().catch(error=>{console.error(holdCode(error));process.exitCode=1})
