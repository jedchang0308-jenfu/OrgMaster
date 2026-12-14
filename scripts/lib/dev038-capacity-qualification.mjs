import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import ts from 'typescript-compiler-api'
import { canonicalize, sha256, assertCapacityReceipt } from './dev012-production-capacity-runner.mjs'
import { SIX_SYSTEM_CAPACITY, assertSixSystemAdmission } from './dev038-six-system-capacity-admission.mjs'
import { readOfficialSixQualification, requiresServingProof, splitQualificationUri } from './dev038-six-baseline.mjs'
const config = JSON.parse(fs.readFileSync(new URL('../../config/dev-038/six-system-capacity-rehearsal.json', import.meta.url), 'utf8'))
const hash = value => sha256(canonicalize(value))
const fail = code => { throw Object.assign(new Error(code), { code }) }
const qualifications = new WeakSet(), poolBindings = new WeakSet()
const PROJECT = 'jenfu-platform-nonprod', REGION = 'asia-east1', BUCKET = 'jenfu-platform-prod-platform-release'
const OWNER_POOL_FILES = Object.freeze({
 platform:{'src/lib/db.ts':'4e03ea3c1734e7f9dcb2c11454f2d36ce2e597331f2db0156a6419cd603b5ed2','src/lib/auth/local-sandbox-database.ts':'6cf3898e6c0f21135a159c6e1263d19c728c5f676e68803019e66dedbc72fa7a'},
 orgmaster:{'server/orgmasterDatabase.ts':'922d6ea151c6b854c62000884aadd4201b0cda9e1093bf118b5ee359e95d95ed','server/orgmasterLocalPrincipalSandbox.ts':'e37a45fc81266cfe7aaeb171d7218b62568712a329840fe9df05635320deee37'},
 'ai-pdm':{'src/lib/db-async-provider.ts':'5a35b645c01c3d3046bbf4db50de6124abca1791505130a55d9f5f989f567502','src/lib/cloud-sql-contract.ts':'35b2a13baa77e7d76ba22ab0673cddaaa53b3a89935a6b2a79792cf736dccabe'},
})
const OWNER_POOL_BASELINES = Object.freeze({platform:'9a5ceae20cf2bf44fc9974b38c72cb415f74ca54',orgmaster:'68f3d70d63f8bfc8a5be47296673ed6942967599','ai-pdm':'4b47365b2434d65c63ad40162bc07545881aad3a'})
// Bounded reuse of the owners' already inspected native source/archive evidence.
// These tuples do not admit another image, source, build, generation or EOL rule.
export const PINNED_NATIVE_POOL_ARTIFACTS = Object.freeze({
 fms:{sourceRevision:'61c8b6397dfdcbf9ccca0d6ab005fde8785c7ba0',imageDigest:'asia-east1-docker.pkg.dev/jenfu-platform-prod/fms-release/jf-fms@sha256:35439282c2d6ef7bf2cdc638d1ad1f07616806ebb6f3fed7abc08af526a974fc',buildId:'60df19b9-7ec1-4871-a35e-5ce7d29a8764',bucket:'jenfu-platform-prod_cloudbuild',object:'source/dev069/1796018693.9525-9bc7c010ae5049dc971fad4ab071bd5a.gz',generation:'1796018698717363',evidenceSha256:'25522b7b6c2bf2007d319f69925a5aa70d2ca1934109a67aea043d31937830c9'},
 projed:{sourceRevision:'285066ed1dffb0b78a7d77a740f5a3e8d5f53ba4',imageDigest:'asia-east1-docker.pkg.dev/jenfu-platform-prod/projed-release/projed-prod@sha256:3f5116582f7ed96cd529093a35220314470da691415fcbebaec32606763502dd',buildId:'be91372b-563f-4d65-9fcd-7e323aa0311e',bucket:'jenfu-platform-prod_asia-east1_cloudbuild',object:'dev139/candidate-285066ed1dff-origin-20261126-r3/source-ab312e3e13bf72ae.tar.gz',generation:'1795674560268102',evidenceSha256:'88368cf471f384a17a27c3132ccc14926d5059f595e0f3eb8d1855680851e12f'},
 'grease-trap':{sourceRevision:'e3ea4fd5ed84f9a6d15ecf49be4f123ce04228b0',imageDigest:'asia-east1-docker.pkg.dev/jenfu-platform-prod/grease-trap-release/app@sha256:076dbbd9c247ff5e9d0ed2147e82f9a42c1f461b17e9440895aebf6323c13ca7',buildId:'5c55569e-530c-4860-9c24-c0d666fbfdb7',bucket:'jenfu-platform-prod_asia-east1_cloudbuild',object:'dev038-grease-trap-source/1796051168.552887-bf166dd3e40d4152972c9e4ed8cbe021.tgz',generation:'1796051172069834',evidenceSha256:'ba604065a4a0ce210c771d1e611765ecc4821d05bbd9554d17df029b970b8dac'},
})

async function logPages(transport, filter) {
 const rows=[],tokens=new Set();let token
 for(let page=0;page<20;page++){
  const value=await transport.request('https://logging.googleapis.com/v2/entries:list',{method:'POST',headers:{'content-type':'application/json','x-goog-user-project':PROJECT},body:JSON.stringify({resourceNames:[`projects/${PROJECT}`],filter,pageSize:1000,...(token?{pageToken:token}:{})})})
  if(!Array.isArray(value.entries??[]))fail('DEV038_CAPACITY_NATIVE_LOG_INVALID')
  rows.push(...(value.entries??[]));token=value.nextPageToken
  if(!token)return rows
  if(tokens.has(token))fail('DEV038_CAPACITY_NATIVE_LOG_INVALID');tokens.add(token)
 }fail('DEV038_CAPACITY_NATIVE_LOG_INVALID')
}
export async function verifyScopedBenchmark({transport,benchmarkRef,sourceLockRef,runnerProvenanceRef,root,githubToken}) {
 if(!benchmarkRef?.uri?.startsWith(`gs://${BUCKET}/receipts/dev-038/capacity/`))fail('DEV038_CAPACITY_BENCHMARK_REF_INVALID')
 const benchmark=(await transport.readJson(benchmarkRef,BUCKET,['receipts'])).value
 assertCapacityReceipt(benchmark,config)
 const job=benchmarkRef.uri.split('/').at(-1).replace(/\.json$/u,'')
 if(!/^dev012-capacity-[a-f0-9]{12}$/u.test(job))fail('DEV038_CAPACITY_NATIVE_JOB_INVALID')
 const source=(await transport.readJson(sourceLockRef,BUCKET,['receipts'])).value
 const provenance=(await transport.readJson(runnerProvenanceRef,BUCKET,['receipts'])).value
 const {collectPlatformRunnerRotationEvidence}=await import('./dev012-runner-rotation-build.mjs')
 const tool=await collectPlatformRunnerRotationEvidence({root,tool:'runner',sourceLockRef,sourceLock:source,runnerProvenanceRef,migrationRunnerImageDigest:provenance.artifactDigest,transport,githubToken})
 if(benchmark.sourceRevisions.platform!==tool.sourceRevision)fail('DEV038_CAPACITY_RUNNER_SOURCE_MISMATCH')
 const common=`resource.type="cloud_run_job" AND resource.labels.project_id="${PROJECT}" AND resource.labels.location="${REGION}" AND resource.labels.job_name="${job}" AND timestamp>="${benchmark.startedAt}" AND timestamp<="${new Date(Date.parse(benchmark.completedAt)+600_000).toISOString()}"`
 const stdout=await logPages(transport,`${common} AND logName="projects/${PROJECT}/logs/run.googleapis.com%2Fstdout"`)
 const native=stdout.filter(row=>row.textPayload===`DEV012_CAPACITY_RECEIPT ${JSON.stringify(benchmark)}`)
 if(native.length!==1)fail('DEV038_CAPACITY_NATIVE_RECEIPT_MISSING')
 // Create audit frames precede the workload. Include the bounded create window.
 const createFilter=`resource.type="cloud_run_job" AND resource.labels.project_id="${PROJECT}" AND resource.labels.location="${REGION}" AND resource.labels.job_name="${job}" AND timestamp>="${new Date(Date.parse(benchmark.startedAt)-600_000).toISOString()}" AND timestamp<="${benchmark.completedAt}" AND protoPayload.serviceName="run.googleapis.com" AND (protoPayload.methodName="/Jobs.CreateJob" OR protoPayload.methodName="google.cloud.run.v1.Jobs.CreateJob" OR protoPayload.methodName="google.cloud.run.v2.Jobs.CreateJob")`
 const audit=await logPages(transport,createFilter)
 const expected={GOOGLE_CLOUD_PROJECT:PROJECT,GOOGLE_CLOUD_REGION:REGION,CLOUD_SQL_INSTANCE:config.target.instance,CLOUD_SQL_INSTANCE_CONNECTION_NAME:config.target.connectionName,POSTGRES_DATABASE:'postgres',PRODUCTION_DATABASE:'jenfu_prod',POSTGRES_IAM_LOGIN:config.target.iamLogin,POSTGRES_SOCKET:`/cloudsql/${config.target.connectionName}`,SOURCE_REVISION_PLATFORM:benchmark.sourceRevisions.platform,SOURCE_REVISION_AI_PDM:benchmark.sourceRevisions.aiPdm,SOURCE_REVISION_ORGMASTER:benchmark.sourceRevisions.orgMaster,CONTRACT_SHA256:config.contractSha256,DEV038_SCOPED_CAPACITY:'true',SOURCE_REVISION_FMS:benchmark.sourceRevisions.fms,SOURCE_REVISION_PROJED:benchmark.sourceRevisions.projed,SOURCE_REVISION_GREASE_TRAP:benchmark.sourceRevisions.greaseTrap}
 const frames=audit.filter(row=>!row.protoPayload?.status?.code).map(row=>row.protoPayload?.response).filter(Boolean).filter(value=>{
  const v1=value.apiVersion==='run.googleapis.com/v1',task=v1?value.spec?.template?.spec?.template?.spec:value.template?.template
  const container=task?.containers?.[0],env=container?.env
  const serviceAccount=v1?task?.serviceAccountName:task?.serviceAccount
  return (v1?value.metadata?.name===job:String(value.name??'').endsWith(`/jobs/${job}`))&&serviceAccount===config.execution.runtimeServiceAccount&&task?.containers?.length===1
   &&container.image===tool.artifactDigest&&canonicalize(container.command)===canonicalize(['node'])&&canonicalize(container.args)===canonicalize(['scripts/dev012-production-capacity-runner.mjs'])
   &&Array.isArray(env)&&env.length===Object.keys(expected).length&&env.every(row=>Object.keys(row).sort().join(',')==='name,value')&&canonicalize(Object.fromEntries(env.map(row=>[row.name,row.value])))===canonicalize(expected)
 })
 if(!frames.length)fail('DEV038_CAPACITY_NATIVE_JOB_INVALID')
 const verification={status:'PASS',benchmarkReceiptSha256:benchmark.receiptSha256,nativeJobName:job,nativeLogSha256:hash(native),nativeJobSha256:hash(frames),runnerInputsSha256:tool.sourceFilesSha256,runnerSourceRevision:tool.sourceRevision,runnerImageDigest:tool.artifactDigest}
 const result={benchmarkRef,benchmark,verification,sourceLockRef,runnerProvenanceRef,toolProofSha256:tool.proofSha256}
 qualifications.add(result);return result
}
export async function publishScopedQualification({transport,qualification}) {
 if(!qualifications.has(qualification))fail('DEV038_CAPACITY_VERIFIED_INPUTS_REQUIRED')
 const core={schemaVersion:'jenfu.dev038.verified-scoped-qualification.v1',...qualification,status:'QUALIFIED',releaseAuthority:false}
 const value={...core,receiptSha256:hash(core)}
 return transport.putJson(`gs://${BUCKET}/receipts/dev-038/capacity-qualified/${qualification.verification.runnerSourceRevision}/${qualification.verification.nativeJobName}.json`,value,{bucket:BUCKET,prefix:'receipts'})
}
export async function readPublishedScopedQualification({transport,qualificationRef}) {
 if(!qualificationRef?.uri?.startsWith(`gs://${BUCKET}/receipts/dev-038/capacity-qualified/`))fail('DEV038_CAPACITY_QUALIFICATION_REF_INVALID')
 // Inspection only. The old issuer cannot perform Platform's native Job and
 // peer-source checks, so never brand this split-source proof for local issuance.
 if(qualificationRef.uri===splitQualificationUri){
  const q=await readOfficialSixQualification(transport,qualificationRef,SIX_SYSTEM_CAPACITY,config)
  return {benchmarkRef:q.benchmarkRef,benchmark:q.benchmark,verification:q.verification,sourceLockRef:q.sourceLockRef,runnerProvenanceRef:q.runnerProvenanceRef,toolProofSha256:q.toolProofSha256}
 }
 const value=(await transport.readJson(qualificationRef,BUCKET,['receipts'])).value
 const {receiptSha256,...core}=value
 assertCapacityReceipt(value.benchmark,config)
 if(hash(core)!==receiptSha256||value.schemaVersion!=='jenfu.dev038.verified-scoped-qualification.v1'||value.status!=='QUALIFIED'||value.releaseAuthority!==false
  ||value.verification?.status!=='PASS'||value.verification.benchmarkReceiptSha256!==value.benchmark.receiptSha256
  ||requiresServingProof(value.benchmark,value.benchmarkRef)||value.verification.runnerSourceRevision!==value.benchmark.sourceRevisions.platform
  ||Object.hasOwn(value.verification,'servingBaseline')||Object.hasOwn(value.verification,'validatorSourceRevision')
  ||qualificationRef.uri!==`gs://${BUCKET}/receipts/dev-038/capacity-qualified/${value.verification.runnerSourceRevision}/${value.verification.nativeJobName}.json`
  ||!/^dev012-capacity-[a-f0-9]{12}$/u.test(value.verification.nativeJobName??'')||!/[a-f0-9]{64}/u.test(value.toolProofSha256??''))fail('DEV038_CAPACITY_QUALIFICATION_REF_INVALID')
 const result={benchmarkRef:value.benchmarkRef,benchmark:value.benchmark,verification:value.verification,sourceLockRef:value.sourceLockRef,runnerProvenanceRef:value.runnerProvenanceRef,toolProofSha256:value.toolProofSha256}
 qualifications.add(result);return result
}

/** Pool roots are read as exact Git objects, not dirty working files. New direct
 * SQL constructors/imports in runtime source require explicit source review. */
export function classifyPoolEntryChanges({root,baselineRevision,sourceRevision,factoryFiles}) {
 if(![baselineRevision,sourceRevision].every(value=>/^[a-f0-9]{40}$/u.test(value??'')))fail('DEV038_CAPACITY_POOL_SOURCE_INVALID')
 const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe'],maxBuffer:32*1024*1024})
 const files=[]
 for(const [file,expected]of Object.entries(factoryFiles)){
  const before=execFileSync('git',['show',`${baselineRevision}:${file}`],{cwd:root,windowsHide:true}),after=execFileSync('git',['show',`${sourceRevision}:${file}`],{cwd:root,windowsHide:true})
  if(sha256(before)!==expected||!before.equals(after))fail('DEV038_CAPACITY_POOL_FACTORY_CHANGED')
  files.push({path:file,sha256:expected})
 }
 const changed=git(['diff','--name-only',baselineRevision,sourceRevision,'--','src','server','lib','app']).split(/\r?\n/u).filter(file=>/\.[cm]?[jt]sx?$/u.test(file)&&!/(?:\.test\.|\.spec\.|__tests__|fixtures)/u.test(file))
 const connections=revision=>{
  const entries=[]
  for(const file of changed){
   let text
   try{text=git(['show',`${revision}:${file}`])}catch(error){if(error.status===128)continue;throw error}
   const source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true),aliases=new Set()
   const driver=value=>/^(?:pg(?:-pool)?|postgres|knex|sequelize|typeorm|@prisma\/client|@neondatabase\/serverless|node:(?:net|tls))$/u.test(value)
   const add=value=>entries.push(`${file}:${value}`)
   for(const statement of source.statements){
    if(ts.isImportDeclaration(statement)&&ts.isStringLiteral(statement.moduleSpecifier)&&driver(statement.moduleSpecifier.text)&&!statement.importClause?.isTypeOnly){
     const clause=statement.importClause
     if(clause?.name)aliases.add(clause.name.text)
     if(clause?.namedBindings){
      if(ts.isNamespaceImport(clause.namedBindings))aliases.add(clause.namedBindings.name.text)
      else for(const element of clause.namedBindings.elements)if(!element.isTypeOnly)aliases.add(element.name.text)
     }
     add(`IMPORT:${statement.moduleSpecifier.text}:${[...aliases].sort().join(',')}`)
    }
   }
   const visit=node=>{
    if((ts.isCallExpression(node)||ts.isNewExpression(node))&&node.expression){
     const expression=node.expression,base=ts.isPropertyAccessExpression(expression)?expression.expression.getText(source):expression.getText(source)
     if(aliases.has(base)||ts.isNewExpression(node)&&['Pool','Client','PgPool','PGPool'].includes(base))add(`${ts.isNewExpression(node)?'NEW':'CALL'}:${expression.getText(source)}`)
     if(ts.isCallExpression(node)&&(expression.kind===ts.SyntaxKind.ImportKeyword||ts.isIdentifier(expression)&&expression.text==='require')&&node.arguments?.[0]&&ts.isStringLiteral(node.arguments[0])&&driver(node.arguments[0].text))add(`DYNAMIC:${node.arguments[0].text}`)
    }
    ts.forEachChild(node,visit)
   };visit(source)
  }
  return entries.sort()
 }
 if(changed.length&&canonicalize(connections(baselineRevision))!==canonicalize(connections(sourceRevision)))fail('DEV038_CAPACITY_NEW_CONNECTION_PATH_REVIEW_REQUIRED')
 return {baselineRevision,sourceRevision,factoryFiles:files,changedRuntimeFiles:changed,newDirectConnectionPaths:[],proofSha256:hash({baselineRevision,sourceRevision,files,changed})}
}
export async function verifyReleasedOwnerPoolBinding({transport,profile,baselineIntentRef,root,sourceRevision}) {
 const expected=SIX_SYSTEM_CAPACITY[profile.application.id],factoryFiles=OWNER_POOL_FILES[profile.application.id]
 const bucketNames={platform:'platform',orgmaster:'orgmaster','ai-pdm':'aipdm'}
 if(!factoryFiles||profile.runtime.poolMax!==expected.pool||profile.target.serviceName!==expected.service||profile.artifact.releaseBucket!==`jenfu-platform-prod-${bucketNames[profile.application.id]}-release`)fail('DEV038_CAPACITY_OWNER_PROFILE_INVALID')
 const bucket=profile.artifact.releaseBucket
 const previous=(await transport.readJson(baselineIntentRef,bucket,['receipts'])).value
 const control=JSON.parse((await transport.readBytes(`gs://${bucket}/control/active.json`,{prefixes:['control']})).bytes.toString())
 const {controlSha256,...core}=control
 if(hash(core)!==controlSha256||control.state!=='FINALIZED'||control.result!=='RELEASED'||control.sourceRevision!==previous.sourceRevision||control.releaseId!==previous.releaseId)fail('DEV038_CAPACITY_OWNER_LINEAGE_INVALID')
 const {releasePaths}=await import('./dev012-owner-release-runtime.mjs')
 const paths=releasePaths(profile,previous,baselineIntentRef.sha256)
 const terminal=JSON.parse((await transport.readBytes(paths.terminal,{prefixes:['receipts']})).bytes.toString())
 const {receiptSha256,...terminalCore}=terminal
 const revision=await transport.getRevision(profile,control.candidateRevision)
 const app=revision.containers?.find(row=>row.name===profile.runtime.containerName)
 if(hash(terminalCore)!==receiptSha256||terminal.status!=='PASS'||terminal.facts?.result!=='RELEASED'||terminal.sourceRevision!==control.sourceRevision||terminal.facts.candidateRevision!==control.candidateRevision||terminal.facts.artifactDigest!==app?.image)fail('DEV038_CAPACITY_OWNER_LINEAGE_INVALID')
 const classification=classifyPoolEntryChanges({root,baselineRevision:OWNER_POOL_BASELINES[profile.application.id],sourceRevision:sourceRevision??previous.sourceRevision,factoryFiles})
 const row={applicationId:profile.application.id,serviceName:profile.target.serviceName,poolMax:profile.runtime.poolMax,sourceRevision:previous.sourceRevision,imageDigest:app.image,sourceProofSha256:hash({baselineIntentRef,controlSha256,receiptSha256,classification})}
 poolBindings.add(row);return row
}
export async function verifyPinnedArtifactPoolBinding({applicationId,transport,evidenceBytes}) {
 const pinned=PINNED_NATIVE_POOL_ARTIFACTS[applicationId]
 if(!pinned||!Buffer.isBuffer(evidenceBytes)||sha256(evidenceBytes)!==pinned.evidenceSha256)fail('DEV038_CAPACITY_PINNED_ARTIFACT_PROOF_INVALID')
 let build
 try{build=await transport.request(`https://cloudbuild.googleapis.com/v1/projects/jenfu-platform-prod/locations/asia-east1/builds/${pinned.buildId}`)}
 catch(error){if(applicationId!=='fms'||error.code!=='MISSING')throw error;build=await transport.request(`https://cloudbuild.googleapis.com/v1/projects/jenfu-platform-prod/locations/global/builds/${pinned.buildId}`)}
 const source=build.sourceProvenance?.resolvedStorageSource
 const actual=(build.results?.images??[]).some(row=>`${row.name.replace(/:[^/@]+$/u,'')}@${row.digest}`===pinned.imageDigest)
 if(build.status!=='SUCCESS'||!actual||source?.bucket!==pinned.bucket||source.object!==pinned.object||String(source.generation)!==pinned.generation)fail('DEV038_CAPACITY_PINNED_ARTIFACT_PROVENANCE_DRIFT')
 const url=`https://storage.googleapis.com/storage/v1/b/${pinned.bucket}/o/${encodeURIComponent(pinned.object)}?generation=${pinned.generation}`
 const metadata=await transport.request(url)
 if(String(metadata.generation)!==pinned.generation||!metadata.crc32c)fail('DEV038_CAPACITY_PINNED_ARTIFACT_PROVENANCE_DRIFT')
 const expected=SIX_SYSTEM_CAPACITY[applicationId]
 const row={applicationId,serviceName:expected.service,poolMax:expected.pool,sourceRevision:pinned.sourceRevision,imageDigest:pinned.imageDigest,sourceProofSha256:hash({pinned,buildSha256:hash(build),archiveMetadataSha256:hash(metadata)})}
 poolBindings.add(row);return row
}
export function buildOwnerCapacityAdmission({qualification,ownerApplicationId,releaseId,sourceRevision,bindings}) {
 if(!qualifications.has(qualification)||bindings.length!==6||bindings.some(row=>!poolBindings.has(row)))fail('DEV038_CAPACITY_VERIFIED_INPUTS_REQUIRED')
 const core={schemaVersion:'jenfu.dev038.six-system-capacity-admission.v1',ownerApplicationId,releaseId,sourceRevision,status:'QUALIFIED',releaseAuthority:false,productionAdmissionRequired:true,benchmark:qualification.benchmark,benchmarkRef:qualification.benchmarkRef,benchmarkVerification:qualification.verification,bindings,
  qualifiedAt:qualification.benchmark.completedAt,expiresAt:new Date(Date.parse(qualification.benchmark.completedAt)+168*3600_000).toISOString()}
 const value={...core,receiptSha256:hash(core)}
 assertSixSystemAdmission({value,intent:{ownerApplicationId,releaseId,sourceRevision},profile:{target:{projectId:'jenfu-platform-prod'},application:{id:ownerApplicationId}}})
 return value
}
export async function produceOwnerCapacityAdmission({transport,qualificationRef,ownerApplicationId,releaseId,sourceLockRef,ownerBindings,pinnedBindings}) {
 if(!['platform','orgmaster'].includes(ownerApplicationId)||!/^[A-Z0-9][A-Z0-9-]{5,63}$/u.test(releaseId??''))fail('DEV038_CAPACITY_OWNER_INPUT_INVALID')
 const bucket=`jenfu-platform-prod-${ownerApplicationId}-release`
 const source=(await transport.readJson(sourceLockRef,bucket,['receipts'])).value
 if(source.ownerApplicationId!==ownerApplicationId||source.releaseId!==releaseId||source.status!=='SOURCE_FROZEN'||source.releaseAuthority!==true||source.clean!==true)fail('DEV038_CAPACITY_OWNER_INPUT_INVALID')
 const qualification=await readPublishedScopedQualification({transport,qualificationRef})
 if(qualification.verification.servingBaseline)fail('DEV038_CAPACITY_PLATFORM_ISSUER_REQUIRED')
 if(!Array.isArray(ownerBindings)||ownerBindings.length!==3||!Array.isArray(pinnedBindings)||pinnedBindings.length!==3)fail('DEV038_CAPACITY_OWNER_INPUT_INVALID')
 const bindings=[]
 for(const row of ownerBindings){
  const profile=JSON.parse(fs.readFileSync(row.profilePath,'utf8'))
  bindings.push(await verifyReleasedOwnerPoolBinding({transport,profile,baselineIntentRef:row.baselineIntentRef,root:row.root,sourceRevision:row.sourceRevision}))
 }
 for(const row of pinnedBindings)bindings.push(await verifyPinnedArtifactPoolBinding({applicationId:row.applicationId,transport,evidenceBytes:fs.readFileSync(row.evidencePath)}))
 const value=buildOwnerCapacityAdmission({qualification,ownerApplicationId,releaseId,sourceRevision:source.sourceRevision,bindings})
 return transport.putJson(`gs://${bucket}/receipts/releases/${releaseId}/six-system-capacity-admission.json`,value,{bucket,prefix:'receipts'})
}
