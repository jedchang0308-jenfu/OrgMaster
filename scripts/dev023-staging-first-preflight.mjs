// Disposable STG runtime job only. No subject, digest, provider errors or SQL rows in logs.
// Run with node --input-type=module and this complete file as the source argument.
// Same local IAM proxy as the service. Inject the existing runtime URL and root pin.
import pg from 'pg'
import { createHash } from 'node:crypto'

const user='dev010-stg-orgmaster-runtime@jenfu-platform-nonprod.iam'
const application='financial-management-system'
const issuer='https://securetoken.google.com/jenfu-platform-nonprod'
const pin=process.env.ORGMASTER_STAGING_FMS_ROOT_SHA256
let client
const newClient=()=>new pg.Client({user,database:'jenfu_stg',host:'127.0.0.1',port:5432,ssl:false,
  application_name:'orgmaster-staging-first-preflight',connectionTimeoutMillis:5000,statement_timeout:10000})
let phase='environment'
try {
  const url=new URL(process.env.ORGMASTER_POSTGRES_URL)
  if(!process.env.CLOUD_RUN_JOB || process.env.ORGMASTER_DEPLOYMENT_ENV!=='staging' ||
    process.env.ORGMASTER_CLOUD_SQL_CONNECTION_NAME!=='jenfu-platform-nonprod:asia-east1:jenfu-platform-nonprod-pg' ||
    !/^[0-9a-f]{64}$/.test(pin??'') || url.hostname!=='127.0.0.1' || (url.port||'5432')!=='5432' ||
    !['postgresql:','postgres:'].includes(url.protocol) || url.password || decodeURIComponent(url.username)!==user ||
    url.pathname!=='/jenfu_stg' || process.env.PGPASSWORD) throw Error()
  phase='connection'
  // The STG proxy permits one connection. A separate TCP probe can occupy it.
  // Retry only transient startup errors, never a transaction or authorization failure.
  for(let attempt=1;attempt<=6;attempt++){
    client=newClient()
    try{await client.connect();break}
    catch(error){
      await client.end().catch(()=>{})
      client=undefined
      if(attempt===6 || !['ECONNREFUSED','ECONNRESET','ETIMEDOUT'].includes(error.code)) throw error
      await new Promise(resolve=>setTimeout(resolve,500))
    }
  }
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
  phase='target'
  const [target]=(await client.query(`SELECT current_database()='jenfu_stg' AND SESSION_USER::text=$1 AND current_user=SESSION_USER
    AND shobj_description(oid,'pg_database')='JENFU_ENVIRONMENT=staging;DEV=DEV-010;SLICE=N1C'
    AND current_setting('transaction_read_only')='on' AS valid
    FROM pg_database WHERE datname=current_database()`,[user])).rows
  if(!target?.valid) throw Error()
  phase='publication'
  const [mode]=(await client.query(`SELECT NOT orgmaster_core.fms_session_publication_enabled_v1() AS disabled,
    EXISTS (SELECT FROM pg_catalog.pg_proc p
      WHERE p.oid=to_regprocedure('orgmaster_core.fms_login_admin_v1(text,timestamptz)')
        AND p.proowner='jenfu_orgmaster_migrator'::regrole AND p.prosecdef
        AND NOT has_function_privilege('jenfu_orgmaster_runtime',p.oid,'EXECUTE')
        AND NOT has_function_privilege(SESSION_USER,p.oid,'EXECUTE')) AS separate`)).rows
  if(!mode?.disabled || !mode.separate) throw Error()
  phase='governance'
  const [record]=(await client.query(`SELECT payload, CURRENT_TIMESTAMP AS now FROM orgmaster_core.read_active_persistence_artifact_v1('orgmaster-governance.v3.json')`)).rows
  const doc=record.payload
  const matches=doc.publishedVersions.filter(v=>v.id===doc.activePolicyVersionId && v.kind==='assignment-governance-v3')
  if(matches.length!==1 || doc.draft.basePolicyVersionId!==doc.activePolicyVersionId) throw Error()
  const policy=matches[0].policy
  phase='initial'
  if(doc.publishedVersions.some(v=>v.externalRoleCatalogs?.some(c=>c.applicationId===application)) ||
    policy.applications.some(a=>a.id===application) || doc.auditEvents.some(e=>e.action==='financial_catalog_staging_first') ||
    [policy,doc.draft].some(p=>[...p.roleAssignments,...p.managementGrants,...(p.administration?.grants??[])].some(g=>g.applicationId===application))) throw Error()
  phase='active_root'
  const now=record.now.toISOString()
  const roots=policy.administration.grants.filter(g=>g.applicationId===null && g.roleCode==='platform_super_admin' &&
    g.status==='active' && g.validFrom<=now && (g.validTo===null || g.validTo>now))
  if(!policy.administration.initializedByCommandId || !Number.isSafeInteger(policy.administration.version) || !roots.length) throw Error()
  phase='unique_identity'
  const accounts=(await client.query(`SELECT principal_id,employee_id,principal_issuer,principal_subject,account_type
    FROM orgmaster_contract.v_active_principal_accounts_v1
    WHERE principal_id=ANY($1::text[]) AND employee_status='active' AND account_type IN('human_personal','human_privileged')`,
    [roots.map(g=>g.principalId)])).rows
  const selected=accounts.filter(a=>a.principal_issuer===issuer && createHash('sha256')
    .update(JSON.stringify([a.principal_id,a.employee_id,a.principal_issuer,a.principal_subject])).digest('hex')===pin)
  const [a]=selected
  if(selected.length!==1 || !a.principal_subject || accounts.some(b=>a.principal_id===b.principal_id &&
    (a.employee_id!==b.employee_id || a.account_type!==b.account_type)) ||
    roots.filter(g=>g.principalId===a.principal_id && g.employeeId===a.employee_id).length!==1) throw Error()
  phase='session_admission'
  const mappings=(await client.query(`SELECT principal_id,employee_id,employee_status,contract_version,mapping_version
    FROM orgmaster_contract.read_orgmaster_session_principals_for_identity_v1($1,$2)`,[issuer,a.principal_subject])).rows
  if(mappings.length!==1 || mappings[0].principal_id!==a.principal_id || mappings[0].employee_id!==a.employee_id ||
    mappings[0].contract_version!=='orgmaster.session-principal.v2' || mappings[0].employee_status!=='active' ||
    !(Number(mappings[0].mapping_version)>0)) throw Error()
  await client.query('ROLLBACK')
  console.log('STAGING_FIRST_PREFLIGHT_PASS')
} catch {
  console.log('STAGING_FIRST_PREFLIGHT_BLOCKED '+phase)
  process.exitCode=1
} finally {await client?.end().catch(()=>{})}
