import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import pg from 'pg'
import {executeMigration} from './lib/dev060-local-native-bootstrap-owner.mjs'
import {unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
import {parseGoogleProjedSetupArgs,validateGoogleProjedSetupConfig,writeGoogleProjedAttemptReport,GOOGLE_PROJED_LOCAL_SOURCE,GOOGLE_PROJED_TASK_DIRECTORY,readR4GoogleTarget} from './lib/dev060-local-google-projed.mjs'

// Operator setup only. The immutable local058 record is the provider source;
// no ADC, token, email lookup, workload impersonation or HTTP verifier exists here.
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..')
const args=parseGoogleProjedSetupArgs(process.argv.slice(2)),config=JSON.parse(fs.readFileSync(args['--config']))
const target=validateGoogleProjedSetupConfig(config),commandId=args['--command-id']
const r4=readR4GoogleTarget(config)
if(r4&&args['--source-ref-sha256']!==config.r4ProviderBinding.referenceSha256)throw Error('LOCAL_GOOGLE_PROJED_SOURCE_MISMATCH')
const report={format:'orgmaster.local-google-projed-setup.v1',commandId,personCommandId:args['--person-command-id'],
 target,providerSource:'immutable orgmaster local058 receipt',providerRequests:0,interactiveGoogleLogin:'NOT_VERIFIED',databaseWrites:0}
const database=new pg.Client({connectionString:config.migratorUrl})
let phase='physical-target'
try {
 await database.connect()
 const physical=(await database.query("SELECT current_setting('data_directory') directory,session_user,current_user,pg_postmaster_start_time() started")).rows[0]
 if(path.resolve(physical.directory).toLowerCase()!==path.resolve(r4?.dataDirectory??GOOGLE_PROJED_TASK_DIRECTORY).toLowerCase()
  ||physical.session_user!=='postgres'||physical.current_user!=='postgres')throw Error('LOCAL_GOOGLE_PROJED_PHYSICAL_TARGET_FORBIDDEN')
 await database.query('SET SESSION AUTHORIZATION jenfu_orgmaster_migrator')
 if(args.prepare){
  phase='frozen-local-migration'
  const revision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()
  const bytes=execFileSync('git',['show',revision+':'+GOOGLE_PROJED_LOCAL_SOURCE],{cwd:root})
  const disk=Buffer.from(fs.readFileSync(path.join(root,GOOGLE_PROJED_LOCAL_SOURCE),'utf8').replaceAll('\r\n','\n'))
  const hash=value=>createHash('sha256').update(value).digest('hex')
  if(hash(bytes)!==hash(disk))throw Error('LOCAL_GOOGLE_PROJED_SOURCE_NOT_FROZEN')
  const sql=unwrapMigrationTransaction(bytes)
  const previous=(await database.query('SELECT source_revision FROM orgmaster_core.local_native_bootstrap_receipts WHERE source_path=$1',[GOOGLE_PROJED_LOCAL_SOURCE])).rows[0]
  report.databaseWrites='NATIVE_OUTCOME_REQUIRES_READBACK'
  await executeMigration(database,{owner:'orgmaster',localOnly:true,version:'local-dev021-orgmaster-059',name:'dev021_google_projed_preauthorization',
   path:GOOGLE_PROJED_LOCAL_SOURCE,sourceSha256:hash(bytes),appliedSha256:hash(sql),sql:sql.toString()},previous?.source_revision??revision)
  report.migration={sourceRevision:previous?.source_revision??revision,installerSourceRevision:revision,sourceSha256:hash(bytes),appliedSha256:hash(sql)}
 }
 phase=args.status?'original-receipt-readback':'native-preauthorization'
 if(args.status){
  const present=(await database.query("SELECT to_regclass('orgmaster_core.local_google_projed_receipts_v1') present")).rows[0].present
  report.receipt=present?(await database.query('SELECT result FROM orgmaster_core.local_google_projed_receipts_v1 WHERE command_id=$1',[commandId])).rows[0]?.result??null:null
  report.status='ORIGINAL_RECEIPT_ONLY_NOT_CURRENT_AUTHORITY'
 }else{
  await database.query('BEGIN ISOLATION LEVEL SERIALIZABLE')
  try {
   report.databaseWrites='NATIVE_OUTCOME_REQUIRES_READBACK'
   report.receipt=(await database.query('SELECT orgmaster_core.initialize_local_google_projed_v1($1,$2,$3) result',
    [commandId,args['--person-command-id'],args['--source-ref-sha256']])).rows[0].result
   await database.query('COMMIT')
  }catch(error){await database.query('ROLLBACK');throw error}
  const rows=(await database.query(`SELECT contract_version,principal_id,principal_kind,employee_id,principal_issuer,principal_subject,
   google_subject,mapping_revision::text,published_at FROM orgmaster_contract.v_projed_principal_admissions_v1
   WHERE principal_id='local-dev021-google-suite' AND principal_issuer='https://securetoken.google.com/jenfu-platform-nonprod'`)).rows
  if(rows.length!==1||rows[0].employee_id!=='employee-local-dev021-google-suite'||rows[0].mapping_revision!==report.receipt.mappingRevision)
   throw Error('LOCAL_GOOGLE_PROJED_NATIVE_READBACK_INVALID')
  const row=rows[0],publication={contractVersion:row.contract_version,principalId:row.principal_id,principalKind:row.principal_kind,
   employeeId:row.employee_id,identityIssuer:row.principal_issuer,identitySubject:row.principal_subject,googleSubject:row.google_subject,
   mappingRevision:row.mapping_revision,publishedAt:row.published_at.toISOString()}
  const privateFile=path.join(path.dirname(args['--config']),'dev021-google-projed-'+commandId+'-admission.private.json')
  const value=JSON.stringify(publication,null,2)+'\n'
  if(fs.existsSync(privateFile)){if(fs.readFileSync(privateFile,'utf8')!==value)throw Error('LOCAL_GOOGLE_PROJED_PRIVATE_READBACK_CONFLICT')}
  else fs.writeFileSync(privateFile,value,{flag:'wx',mode:0o600})
  report.privateAdmissionFile=privateFile;report.databaseWrites='NATIVE_PREAUTHORIZATION_RECORDED'
 }
 report.result='PASS_FOR_RECORDED_SCOPE'
}catch(error){
 report.result='FAIL_OR_UNKNOWN_OUTCOME_READBACK_REQUIRED';report.phase=phase
 report.errorCode=error.databaseCode??error.code??'LOCAL_GOOGLE_PROJED_SETUP_FAILED'
 if(/^[A-Z][A-Z0-9_]{1,100}$/u.test(error.message??''))report.reason=error.message
 process.exitCode=1
}finally{
 await database.end()
 console.log(JSON.stringify(writeGoogleProjedAttemptReport(path.join(root,'output/dev060-local-host'),report,{status:args.status})))
}
