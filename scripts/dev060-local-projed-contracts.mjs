import fs from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import pg from 'pg'
import {executeMigration} from './lib/dev060-local-native-bootstrap-owner.mjs'
import {unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
const root=fileURLToPath(new URL('../',import.meta.url))
const args=process.argv.slice(2)
const option=name=>{const i=args.indexOf(name);if(i<0||!path.isAbsolute(args[i+1]??''))throw Error('LOCAL_PROJED_ARGUMENT_INVALID');return args[i+1]}
if(args.some((arg,i)=>i%2===0&&!['--cluster-record','--runtime-config','--receipt'].includes(arg))||args.length!==6)throw Error('LOCAL_PROJED_ARGUMENT_INVALID')
if(process.env.NODE_ENV==='production'||process.env.K_SERVICE||process.env.K_REVISION)throw Error('LOCAL_PROJED_DEVELOPMENT_REQUIRED')
const clusterFile=option('--cluster-record'),configFile=option('--runtime-config'),receiptFile=option('--receipt')
const read=async file=>JSON.parse(await fs.readFile(file,'utf8'))
const cluster=await read(clusterFile),config=await read(configFile),db=new URL(config.databaseUrl),origin=new URL(config.origin)
if(config.format!=='orgmaster.local-host.v1'||config.mode!=='integrated'||origin.protocol!=='http:'||!['localhost','127.0.0.1'].includes(origin.hostname)
 ||cluster.connection?.host!=='127.0.0.1'||Number(db.port)!==cluster.port||Number(cluster.connection.port)!==cluster.port
 ||db.hostname!=='127.0.0.1'||!/^\/jenfu_local_[a-z0-9_]+$/.test(db.pathname)||!path.isAbsolute(cluster.dataDirectory)
 ||cluster.connection.user!=='postgres')throw Error('LOCAL_PROJED_CONTROL_TARGET_INVALID')
const postmaster=(await fs.readFile(path.join(cluster.dataDirectory,'postmaster.pid'),'utf8')).split(/\r?\n/)
if(Number(postmaster[0])!==cluster.pid||Number(postmaster[3])!==cluster.port)throw Error('LOCAL_PROJED_POSTMASTER_MISMATCH')
const sourceRevision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()
const sourcePath='db/migrations/local/060_dev060_late_projed_contract_readers.sql'
const frozen=execFileSync('git',['show',sourceRevision+':'+sourcePath],{cwd:root})
const bytes=Buffer.from((await fs.readFile(path.join(root,sourcePath),'utf8')).replaceAll('\r\n','\n'))
const hash=value=>createHash('sha256').update(value).digest('hex')
if(hash(frozen)!==hash(bytes))throw Error('LOCAL_PROJED_SOURCE_NOT_FROZEN')
const sql=unwrapMigrationTransaction(bytes)
const client=new pg.Client({...cluster.connection,database:db.pathname.slice(1),connectionTimeoutMillis:5000})
const report={scope:'OrgMaster local late-created ProJED contract ACL only; no business grants or data rewrite',sourceRevision,
 target:{host:'127.0.0.1',port:cluster.port,database:db.pathname.slice(1),postmasterPid:cluster.pid},
 migration:{path:sourcePath,sourceSha256:hash(bytes),appliedSha256:hash(sql)},status:'FAIL',startedAt:new Date().toISOString()}
const runtimeFunctions=['read_projed_application_administrators_v1()','read_projed_external_qualification_v1(text,text)',
 'read_projed_calendar_principal_v1(text)','read_projed_employee_link_v1(text,text)','read_projed_employee_relationship_v1(text,text)']
try{
 await client.connect()
 const physical=(await client.query("SELECT current_database() db,host(inet_server_addr()) host,inet_server_port() port,current_setting('data_directory') root,session_user,current_user")).rows[0]
 if(physical.db!==db.pathname.slice(1)||physical.host!=='127.0.0.1'||physical.port!==cluster.port
  ||path.resolve(physical.root).toLowerCase()!==path.resolve(cluster.dataDirectory).toLowerCase()||physical.session_user!=='postgres'||physical.current_user!=='postgres')throw Error('LOCAL_PROJED_PHYSICAL_TARGET_INVALID')
 report.coreBefore=(await client.query("SELECT rolname,has_schema_privilege(rolname,'orgmaster_core','USAGE') can_use,has_schema_privilege(rolname,'orgmaster_core','CREATE') can_create FROM pg_roles WHERE rolname=ANY($1::text[]) ORDER BY rolname",[['projed_runtime_disposable','projed_migrator_disposable']])).rows
 if(report.coreBefore.length!==2)throw Error('LOCAL_PROJED_CONSUMERS_REQUIRED')
 await client.query('SET SESSION AUTHORIZATION jenfu_orgmaster_migrator')
 const previous=(await client.query('SELECT source_revision FROM orgmaster_core.local_native_bootstrap_receipts WHERE source_path=$1',[sourcePath])).rows[0]
 report.applied=await executeMigration(client,{owner:'orgmaster',localOnly:true,version:'local-dev060-orgmaster-060',name:'dev060_late_projed_contract_readers',path:sourcePath,sourceSha256:hash(bytes),appliedSha256:hash(sql),sql},previous?.source_revision??sourceRevision)
 await client.query('RESET SESSION AUTHORIZATION')
 report.runtime={}
 await client.query('BEGIN READ ONLY')
 try{
  await client.query('SET LOCAL ROLE projed_runtime_disposable')
  await client.query('SELECT * FROM orgmaster_contract.v_projed_application_administrators_v1 LIMIT 0')
  const funcs=(await client.query("SELECT signature,has_function_privilege(current_user,('orgmaster_contract.'||signature)::regprocedure,'EXECUTE') allowed FROM unnest($1::text[]) signature",[runtimeFunctions])).rows
  if(funcs.some(f=>!f.allowed))throw Error('LOCAL_PROJED_RUNTIME_ACL_INCOMPLETE')
  report.runtime={sessionRole:'projed_runtime_disposable',viewLimit0:'PASS',functions:funcs}
 }finally{await client.query('ROLLBACK')}
 await client.query('BEGIN READ ONLY')
 try{
  await client.query('SET LOCAL ROLE projed_migrator_disposable')
  await client.query("SELECT * FROM orgmaster_contract.read_projed_authority_admission_v1('local-active')")
  report.ownerReader={sessionRole:'projed_migrator_disposable',authorityAdmission:'PASS'}
 }finally{await client.query('ROLLBACK')}
 report.coreAfter=(await client.query("SELECT rolname,has_schema_privilege(rolname,'orgmaster_core','USAGE') can_use,has_schema_privilege(rolname,'orgmaster_core','CREATE') can_create FROM pg_roles WHERE rolname=ANY($1::text[]) ORDER BY rolname",[['projed_runtime_disposable','projed_migrator_disposable']])).rows
 if(JSON.stringify(report.coreBefore)!==JSON.stringify(report.coreAfter))throw Error('LOCAL_PROJED_CORE_ACL_CHANGED')
 report.ledger=(await client.query('SELECT source_path,btrim(source_sha256) source_sha256,btrim(applied_sha256) applied_sha256,source_revision FROM orgmaster_core.local_native_bootstrap_receipts WHERE source_path=$1',[sourcePath])).rows[0]
 report.status='PASS_CONTRACT_ACL_ONLY'
}catch(error){report.errorCode=error.databaseCode??error.code??'LOCAL_PROJED_PREPARE_FAILED';if(/^[A-Z][A-Z0-9_]+$/.test(error.message??''))report.reason=error.message;process.exitCode=1}
finally{await client.end().catch(()=>{});report.completedAt=new Date().toISOString();await fs.writeFile(receiptFile,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});console.log(JSON.stringify({status:report.status,errorCode:report.errorCode,receipt:receiptFile,sourceRevision}))}
