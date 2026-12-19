import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { assertRunnerTarget, metadataAccessToken } from './lib/dev012-production-migration-runner.mjs'
import { TARGET, databaseOptions } from './lib/orgmaster-production-database.mjs'

// Approval is bound to two existing ERP appointments. This runner cannot appoint anyone.
const owners = ['1a862900665a2ee596a426a5a842a79d5b661038ae34bb9840dfeba0abd1573b', 'e3477dba5ba8126eaacbedc5adb34cac6c5ff22afda0521b32f181ffb0e455a7']
const job = 'orgmaster-prod-erp149-decision'
const digest = 'f9b12716df4c54c15fc11d1807d596e7dd4196a247701f79218d65bdf594b082'
const decisions = ['c816c45f-5091-4843-ae3c-971ec8c272a9','376d3233-1edc-4c02-a810-b96f121a7538']
const requireValid = ok => { if (!ok) throw Error('ERP_CONTROL_HOLD') }
export async function verify(db, apply, expected) {
  const { rows } = await db.query(readFileSync(new URL('./erp149-decision.sql', import.meta.url),'utf8'),[owners])
  requireValid(rows.length === 2 && rows.every((r,i) => r.owner_hash === owners[i] && r.proof &&
    r.proof[1] === '8c64585572da7c57a55d52afd94714a1a43f2549a5c8bf18fa35f6128e64c723'))
  for (const key of ['principal_id','employee_id','principal_subject']) requireValid(rows[0][key] && rows[1][key] && rows[0][key] !== rows[1][key])
  const binding = rows.map(r => r.binding).join('')
  if (expected) requireValid(expected === binding)
  const results = []
  for (const [i,r] of rows.entries()) {
    const { rows:[{status}] } = await db.query('SELECT orgmaster_core.apply_erp_admin_decision_v1($1,$2,$3,$4,$5,$6,$7) AS status',
      [decisions[i],r.principal_id,r.employee_id,r.assignment_version,digest,r.exact_proof,apply])
    if (status !== 'NOT_FOUND') {
      const check = await db.query(`SELECT 1 FROM orgmaster_contract.read_erp_session_authority_v2($1,$2,$3,$4)
        WHERE erp_admin_grant->>'sha256'=$5 AND erp_admin_grant->>'version'='erp-hcm.admin.0.149.r3.2'`,
        [r.principal_id,r.employee_id,r.principal_issuer,r.principal_subject,digest])
      requireValid(check.rowCount === 1)
    }
    results.push(status)
  }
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
  const {default:pg} = await import('pg')
  const db = new pg.Client(databaseOptions(env, await metadataAccessToken(fetch)))
  await db.connect()
  try {
    await db.query(apply ? 'BEGIN ISOLATION LEVEL SERIALIZABLE' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    await db.query('SET LOCAL ROLE jenfu_orgmaster_migrator')
    await db.query("SET LOCAL lock_timeout='3s'")
    const result = await verify(db,apply,binding)
    await db.query('COMMIT')
    console.log(JSON.stringify(result))
  } finally { await db.end() }
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) run().catch(()=>{console.error('ERP_CONTROL_HOLD');process.exitCode=1})
