import {readFile,writeFile,mkdir,stat} from 'node:fs/promises'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {execFileSync} from 'node:child_process'
import pg from 'pg'
import {createServer} from 'vite'
import {unwrapMigrationTransaction} from './lib/dev040-orgmaster-independent-release.mjs'
import {executeMigration} from './lib/dev060-local-native-bootstrap-owner.mjs'
import {readR4GoogleTarget} from './lib/dev060-local-google-projed.mjs'

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..'),args=process.argv.slice(2),option=n=>args[args.indexOf(n)+1]
const configPath=option('--config'),referencePath=option('--provider-reference'),commandId=option('--command-id')
const verifyOnly=args.includes('--verify-only'),statusOnly=args.includes('--status'),projectId='jenfu-platform-nonprod'
const referenceSha256=option('--provider-sha256')
const uidPin='f61e7899fd7bb912192ff283a51a7d87f17d0ff733669b3fbb082c718c0196d3'
const hash=v=>createHash('sha256').update(v).digest('hex'),actor='owner-workload:orgmaster-local-google-preauthorization'
if(!args.includes('--config')||!path.isAbsolute(configPath??'')||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(commandId??'')||
 (!statusOnly&&(!args.includes('--provider-reference')||!path.isAbsolute(referencePath??'')||!args.includes('--provider-sha256')||!/^[a-f0-9]{64}$/.test(referenceSha256??'')))||process.env.NODE_ENV==='production'||process.env.K_SERVICE||process.env.K_REVISION)throw Error('LOCAL_GOOGLE_ARGUMENTS_FORBIDDEN')
for(let i=0;i<args.length;i++){
 if(['--config','--command-id','--provider-reference','--provider-sha256'].includes(args[i]))i++
 else if(!['--verify-only','--status','--prepare'].includes(args[i]))throw Error('LOCAL_GOOGLE_ARGUMENTS_FORBIDDEN')
}
const config=JSON.parse(await readFile(configPath,'utf8')),target=new URL(config.migratorUrl),runtimeTarget=new URL(config.databaseUrl),origin=new URL(config.origin)
const r4=readR4GoogleTarget(config)
if(r4&&!statusOnly&&(path.resolve(referencePath)!==path.resolve(config.r4ProviderBinding.referenceFile)||referenceSha256!==config.r4ProviderBinding.referenceSha256))throw Error('LOCAL_GOOGLE_REFERENCE_INVALID')
if(config.format!=='orgmaster.local-host.v1'||config.mode!=='integrated'||origin.protocol!=='http:'||origin.origin!==config.origin||
 !['localhost','127.0.0.1'].includes(origin.hostname)||target.hostname!=='127.0.0.1'||target.port!=='53461'||target.pathname!=='/jenfu_local_shared_daily'||
 runtimeTarget.host!==target.host||runtimeTarget.pathname!==target.pathname||path.resolve(config.disposableDataDirectory??'').toLowerCase()!==path.resolve(r4?.dataDirectory??path.resolve(root,'.codex-tmp/dev021-pg')).toLowerCase()||
 config.environment?.JENFU_FIREBASE_PROJECT_ID!==projectId||config.environment?.JENFU_IDENTITY_ISSUER!=='https://securetoken.google.com/'+projectId)throw Error('LOCAL_GOOGLE_TARGET_FORBIDDEN')
let client,delivery,loader,phase='provider-reference'
const report={format:'orgmaster.local-google-preauthorization.v1',commandId,interactiveGoogleLogin:'NOT_VERIFIED',providerAuth:'platform-owner-evidence-record',providerRequests:0,databaseWrites:0}
try{
 let proof
 if(!statusOnly){
  const referenceBytes=await readFile(referencePath),reference=JSON.parse(referenceBytes)
  if(hash(referenceBytes)!==referenceSha256||reference.project!==projectId||reference.provider?.issuer!=='https://securetoken.google.com/'+projectId||
   typeof reference.provider.firebaseUid!=='string'||hash(reference.provider.firebaseUid)!==uidPin||
   typeof reference.provider.googleProviderId!=='string'||!reference.provider.googleProviderId||reference.provider.emailVerified!==true||reference.provider.disabled!==false||
   reference.writes!==0||reference.realGoogleLogin!=='NOT_RUN')throw Error('LOCAL_GOOGLE_REFERENCE_INVALID')
  // Platform owns this successful lookup. Digest-bound metadata is operator
  // preauthorization input only; it never establishes an interactive login.
  const recordedAt=(await stat(referencePath)).mtime.toISOString()
  const proofPath=path.join(root,'.codex-tmp/dev021-google-provider-'+commandId+'.json')
  proof={contractVersion:report.format,projectId,issuer:reference.provider.issuer,subject:reference.provider.firebaseUid,
   googleSubject:reference.provider.googleProviderId,providerId:'google.com',emailVerified:true,disabled:false,readbackRecordedAt:recordedAt,sourceRefSha256:referenceSha256}
  await mkdir(path.join(root,'.codex-tmp'),{recursive:true})
  try{await writeFile(proofPath,JSON.stringify(proof,null,2)+'\n',{flag:'wx'})}catch(error){if(error.code!=='EEXIST')throw error
   const original=JSON.parse(await readFile(proofPath,'utf8'));if(JSON.stringify(original)!==JSON.stringify(proof))throw Error('LOCAL_GOOGLE_RECORDED_PROOF_CONFLICT')}
  Object.assign(report,{providerMetadata:'BOUND_PLATFORM_READBACK_REUSED',projectId,issuer:proof.issuer,uidSha256:uidPin,readbackRecordedAt:recordedAt,sourceRefSha256:referenceSha256})
 }
 if(verifyOnly){report.status='provider-metadata-only';report.databaseWrites=0}
 else{
  phase='physical-target-guard';client=new pg.Client({connectionString:config.migratorUrl});await client.connect()
  const physical=(await client.query("SELECT current_setting('data_directory') root,session_user,current_user")).rows[0]
  if(path.resolve(physical.root).toLowerCase()!==path.resolve(config.disposableDataDirectory).toLowerCase()||physical.session_user!=='postgres'||physical.current_user!=='postgres')throw Error('LOCAL_GOOGLE_PHYSICAL_TARGET_FORBIDDEN')
  await client.query('SET SESSION AUTHORIZATION jenfu_orgmaster_migrator')
  if(statusOnly){
   phase='native-receipt-status'
   const value=(await client.query('SELECT result FROM orgmaster_core.local_google_person_receipts_v1 WHERE command_id=$1',[commandId])).rows[0]
   report.receipt=value?.result??null;report.status=value?'recorded':'not-recorded'
  }else{
   phase='native-local-migration'
   if(args.includes('--prepare')){
    const sourcePath='db/migrations/local/058_dev021_google_test_person.sql',sourceRevision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim()
    const bytes=Buffer.from((await readFile(path.join(root,sourcePath),'utf8')).replaceAll('\r\n','\n'))
    const committed=execFileSync('git',['show',sourceRevision+':'+sourcePath],{cwd:root})
    if(hash(bytes)!==hash(Buffer.from(committed.toString('utf8').replaceAll('\r\n','\n'))))throw Error('LOCAL_GOOGLE_SOURCE_NOT_FROZEN')
    const sql=unwrapMigrationTransaction(bytes),previous=(await client.query('SELECT source_revision FROM orgmaster_core.local_native_bootstrap_receipts WHERE source_path=$1',[sourcePath])).rows[0]
    report.databaseWrites='NATIVE_OUTCOME_REQUIRES_READBACK'
    await executeMigration(client,{owner:'orgmaster',localOnly:true,version:'local-dev021-orgmaster-058',name:'dev021_google_test_person',path:sourcePath,sourceSha256:hash(bytes),appliedSha256:hash(sql),sql},previous?.source_revision??sourceRevision)
   }
   Object.assign(process.env,config.environment,{NODE_ENV:'development',JENFU_LOCAL_HOST_MODE:'integrated',ORGMASTER_PUBLIC_BASE_URL:config.origin,ORGMASTER_POSTGRES_URL:config.databaseUrl})
   loader=await createServer({configFile:false,server:{middlewareMode:true},appType:'custom',logLevel:'silent'})
   const {publishAfterOrgmasterPdmRevocation}=await loader.ssrLoadModule('/server/orgmasterPdmPublication.ts')
   delivery=new pg.Client({connectionString:config.migratorUrl});await delivery.connect();await delivery.query('SET SESSION AUTHORIZATION jenfu_orgmaster_migrator')
   phase='native-coordinated-preauthorization'
   report.databaseWrites='NATIVE_OUTCOME_REQUIRES_READBACK'
   report.receipt=await publishAfterOrgmasterPdmRevocation({actor,commandKey:commandId,ownerDelivery:true,
    request:{contractVersion:report.format,commandId,uidSha256:uidPin,sourceRefSha256:proof.sourceRefSha256},
    enabled:async db=>(await db.query('SELECT orgmaster_core.pdm_session_publication_enabled_v1() enabled')).rows[0].enabled,
    transaction:async run=>{await client.query('BEGIN');try{const value=await run();await client.query('COMMIT');return value}catch(e){await client.query('ROLLBACK');throw e}},
    database:()=>client,deliveryDatabase:()=>delivery,
    write:async()=>(await client.query('SELECT orgmaster_core.initialize_local_google_person_v1($1,$2) result',[commandId,proof])).rows[0].result})
   report.status='preauthorized-await-native-identity-ack'
   report.databaseWrites='NATIVE_PREAUTHORIZATION_RECORDED'
  }
 }
 report.result='PASS_FOR_RECORDED_SCOPE'
}catch(error){report.result='FAIL';report.phase=phase;report.errorCode=typeof error.code==='string'?error.code:'LOCAL_GOOGLE_OPERATION_FAILED';if(/^[A-Z][A-Z0-9_]{1,100}$/.test(error.message??''))report.reason=error.message;process.exitCode=1}
finally{
 await delivery?.end();await client?.end();await loader?.close()
 await mkdir(path.join(root,'output/dev060-local-host'),{recursive:true})
  await writeFile(path.join(root,'output/dev060-local-host/google-preauthorization-'+commandId+(verifyOnly?'-provider-record':statusOnly?'-status':'')+'.json'),JSON.stringify(report,null,2)+'\n')
 console.log(JSON.stringify(report))
}
