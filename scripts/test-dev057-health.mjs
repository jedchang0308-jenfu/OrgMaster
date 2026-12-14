import {addConcurrentLoginEmployees,compareCurrentGovernance,measureGrowth,prepareJourneyGroup} from './test-dev057-current-governance.mjs'
import {comparePdmDirectory} from './lib/dev057-directory-pdm-comparison.mjs'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdir,readFile,writeFile,unlink} from 'node:fs/promises'
import {resolve,relative,sep} from 'node:path'
import {pathToFileURL} from 'node:url'
import {execFileSync} from 'node:child_process'
import {createHash,randomBytes} from 'node:crypto'
import {createDisposablePostgresManager} from './lib/dev014-disposable-postgres.mjs'
import {resolvePostgresBin} from './lib/dev047-postgres-qc-contract.mjs'
import {createAdministrativeHumanFixture} from './lib/dev070-administration-postgres-fixture.mjs'
import pg from 'pg'
const [platformPath,mode='compare',minutes='0',candidatePath]=process.argv.slice(2)
const matrix=['profile','journey-check','journeys'].includes(mode)
assert.ok(platformPath && (matrix||['compare','growth','direct','platform','concurrent','sparse','identity'].includes(mode)))
assert.ok(/^\d+$/.test(minutes) && Number(minutes)<=4320)
assert.ok(!process.env.K_SERVICE && !process.env.K_REVISION)
if(mode==='concurrent'||mode==='sparse'||mode==='identity'||matrix) {
  assert.equal(minutes,'0','Duration is not supported in this mode')
  assert.ok(!process.env.JENFU_LOCAL_HOST_MODE && process.env.ORGMASTER_DEPLOYMENT_ENV!=='production')
}
const root=process.cwd(),output=resolve(root,'output/dev057-login-performance/health-'+Date.now())
const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
if(Number(minutes)||mode==='concurrent'||mode==='journeys') assert.equal(execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim(),'')
console.log('DEV057_HEALTH',revision,output)
await mkdir(output,{recursive:true})
const platform=resolve(platformPath)
const sourceRoot=candidatePath?resolve(candidatePath):platform
if(mode==='concurrent'||mode==='sparse'||(matrix && mode!=='profile'))assert.ok(candidatePath && sourceRoot!==platform,'Specify an independent Platform candidate checkout')
const gitAt=(cwd,...args)=>execFileSync('git',['--no-optional-locks',...args],{cwd,encoding:'utf8'}).trim()
const broker='src/lib/auth/dev015-target-login-broker.ts'
const manifest=JSON.parse(await readFile(platform+'/output/dev-015/target-login/final-pg-backup.json','utf8'))
const old=['concurrent','sparse'].includes(mode)?null:JSON.parse(await readFile(platform+'/output/dev-015/target-login/binding.json','utf8'))
const digest=b=>createHash('sha256').update(b).digest('hex')
const dump=resolve(platform,manifest.dump),globals=await readFile(resolve(platform,manifest.globals))
if(digest(await readFile(dump))!==manifest.dumpSha256||digest(globals)!==manifest.globalsSha256)throw Error('BACKUP_HASH_MISMATCH')
assert.equal(manifest.dumpSha256,'129005d41608985db18176d0178ff54bd43f833926e4002c5e14e8ea9f56b5f1')
assert.equal(manifest.globalsSha256,'ab40806d2e2b5efc8e1097f773ae7589b55deaf434205398cb1c738b08c71fd8')
const globalsText=globals.toString('utf8')
if((globalsText.match(/^CREATE ROLE postgres;$/gm)??[]).length!==1)throw Error('EXPECTED_BOOTSTRAP_POSTGRES_ROLE')
const appliedGlobals=globalsText.replace(/^CREATE ROLE postgres;\r?\n/m,'')
const globalsFile=resolve(output,'restore-globals.sql')
const manager=createDisposablePostgresManager({maxConnections:24})
const handle=await manager.startDisposablePostgres({purpose:'DEV-057 login same-data restored isolation'})
const clients=[]
const connect=async user=>{const c=new pg.Client({host:handle.host,port:handle.port,database:handle.databaseName,user,ssl:false,statement_timeout:30000,lock_timeout:5000});await c.connect();clients.push(c);return c}
const runtimeRecord={taskRoot:handle.taskRoot,dataRoot:handle.dataRoot,process:handle.process,port:handle.port,fixturePid:process.pid}


const loginMigrations=['111_dev057_scoped_session_principal','112_dev057_directory_orgmaster_qualification','113_dev057_login_statement_reuse','114_dev057_directory_login_inputs']
const through116=[...loginMigrations,'115_dev057_current_governance_inputs','116_dev057_pdm_publication_protocol']
const currentRead='117_dev057_current_governance_read'
const assembly='118_dev057_directory_batch_assembly'
const identity='119_dev057_identity_scoped_mappings'
const directoryReuse='120_dev057_directory_relationship_reuse'
const loginInputs='121_dev057_login_publication_inputs'
const through120=[...through116,currentRead,assembly,identity,directoryReuse]
const currentMigrations=[...through120,loginInputs]
async function migrate(names,client=handle.client) {
  const hashes={}
  for (const name of names) {
    const sql=(await readFile('db/migrations/'+name+'.sql','utf8')).replaceAll('\r\n','\n')
    await client.query(sql)
    hashes[name]=digest(sql)
  }
  await client.query('ANALYZE')
  return hashes
}

try {
  await writeFile(resolve(output,'runtime.json'),JSON.stringify(runtimeRecord,null,2)+'\n',{flag:'wx'})
  await writeFile(globalsFile,appliedGlobals,{flag:'wx'})
  const bin=resolvePostgresBin().bin,args=['-h',handle.host,'-p',String(handle.port),'-U','postgres','-d',handle.databaseName]
  try {
    execFileSync(resolve(bin,'psql.exe'),[...args,'-v','ON_ERROR_STOP=1','-f',globalsFile],{windowsHide:true,stdio:'pipe'})
  } finally {await unlink(globalsFile)}
  console.log('DEV057_BACKUP_HASH_VERIFIED_RESTORE_BEGIN')
  const restore=database=>execFileSync(resolve(bin,'pg_restore.exe'),[...args.slice(0,-1),database,'--exit-on-error',dump],{windowsHide:true,stdio:'pipe'})
  restore(handle.databaseName)
  if(mode==='concurrent') await concurrentLogin()
  else if(mode==='identity') {
    const file='scripts/lib/dev057-identity-comparison.mjs'
    const report={mode,sourceRevision:revision,postgres:handle.serverVersion,dumpSha256:manifest.dumpSha256,
      testSource:digest(await readFile(file)),cases:[],status:'FAILED'}
    try {
      assert.match(handle.serverVersion,/^18\./)
      report.migrations=await migrate([...through116,currentRead,assembly])
      const {compareIdentity}=await import('./lib/dev057-identity-comparison.mjs')
      await compareIdentity(handle,old,await publicationFixture(),report.cases,connect,async()=>{
        Object.assign(report.migrations,await migrate([identity,directoryReuse,loginInputs]))
      })
      report.status='PASS'
    } finally {
      await writeFile(resolve(output,'identity.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
    }
  }
  else if(mode==='sparse') {
    const report={mode,sourceRevision:revision,postgres:handle.serverVersion,dumpSha256:manifest.dumpSha256,
      backupRevision:gitAt(platform,'rev-parse','HEAD'),cases:[],status:'FAILED'}
    try {
      assert.match(handle.serverVersion,/^18\./)
      report.migrations=await migrate(through120)
      const adapter=resolve(sourceRoot,'scripts/lib/dev022-administration-lifecycle-fixture.mjs')
      assert.equal(gitAt(sourceRoot,'status','--porcelain'),'')
      report.platformRevision=gitAt(sourceRoot,'rev-parse','HEAD')
      report.platformHelper=digest(await readFile(adapter))
      report.testSource=digest(await readFile('scripts/lib/dev057-directory-pdm-comparison.mjs'))
      const {createAdministrationLifecycleFixtureDispatch}=await import(pathToFileURL(adapter).href)
      await comparePdmDirectory(handle,await publicationFixture(),report.cases,connect,createAdministrationLifecycleFixtureDispatch,async()=>{
        Object.assign(report.migrations,await migrate([loginInputs]))
      })
      assert.equal(gitAt(sourceRoot,'rev-parse','HEAD'),report.platformRevision)
      assert.equal(digest(await readFile(adapter)),report.platformHelper)
      report.status='PASS'
    } finally {
      await writeFile(resolve(output,'sparse.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
    }
  }
  else if(matrix) await runMatrix(restore)
  else await singlePrincipal()
} finally {
  await Promise.allSettled(clients.map(c=>c.end()))
  const cleanup=await handle.cleanup()
  await writeFile(resolve(output,'cleanup.json'),JSON.stringify(cleanup,null,2)+'\n')
  console.log('DEV057_RESTORED_FIXTURE_CLEANED '+JSON.stringify(cleanup))
  if(mode==='concurrent'||mode==='sparse'||mode==='identity'||matrix) assert.ok(cleanup.clusterStopped && cleanup.portReleased && cleanup.tempRemoved)
}

async function concurrentLogin() {
  const report={status:'BLOCKED',stage:'migration',planned:10,sourceRevision:revision,
    dumpSha256:manifest.dumpSha256,globalsSha256:manifest.globalsSha256,platform:sourceRoot,processId:process.pid,
    postgres:handle.serverVersion,node:process.version}
  let vite
  try {
    report.backupRevision=gitAt(platform,'rev-parse','HEAD')
    report.platformRevision=gitAt(sourceRoot,'rev-parse','HEAD')
    assert.equal(gitAt(sourceRoot,'status','--porcelain'),'','Platform candidate has uncommitted changes')
    assert.match(handle.serverVersion,/^18\./)
    report.migrations=await migrate(currentMigrations)
    report.stage='module-loading'
    process.env.NODE_ENV='test'
    process.env.DEV057_LOGIN_PLATFORM_ROOT=sourceRoot
    const {createServer}=await import('vite')
    vite=await createServer({configFile:resolve(root,'scripts/lib/dev057-login-performance.config.mts'),configLoader:'runner',
      server:{middlewareMode:true,watch:null,hmr:false},appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}})
    const {runConcurrentLogin}=await vite.ssrLoadModule('/scripts/lib/dev057-concurrent-login.mts')
    // Fingerprint the actual read-only Platform sources and the initializer.
    report.platformSources={}
    for(const file of vite.environments.ssr.moduleGraph.fileToModulesMap.keys()) {
      const key=relative(sourceRoot,file)
      if(key.startsWith('src'+sep)) {
        report.platformSources[key]=digest(await readFile(file))
      }
    }
    assert.ok(Object.keys(report.platformSources).length)
    const helper='scripts/lib/dev022-administration-lifecycle-fixture.mjs'
    const helperPath=resolve(sourceRoot,helper)
    report.platformSources[helper]=digest(await readFile(helperPath))
    const {initializePrincipalForAdministrationFixture}=await import(pathToFileURL(helperPath).href)
    await runConcurrentLogin(handle,report,addConcurrentLoginEmployees,(database,principalId)=>
      initializePrincipalForAdministrationFixture({database,handle,principalId}))
    assert.equal(gitAt(sourceRoot,'rev-parse','HEAD'),report.platformRevision)
    assert.equal(gitAt(sourceRoot,'status','--porcelain'),'')
    assert.equal(gitAt(root,'rev-parse','HEAD'),revision)
    assert.equal(gitAt(root,'status','--porcelain'),'')
  } catch(error) {
    // Never serialize assertion operands, authentication headers, redirect URLs or response bodies.
    report.failure=error?.name==='AssertionError'?'assertion':'execution'
    report.failureName=error?.name??'Error'
    if(/^[A-Z0-9_]+$/.test(error?.code??'')) report.failureCode=error.code
    if(/^[A-Z0-9]{5}$/.test(error?.code??'')) report.sqlState=error.code
    if(report.status==='PASS') report.status='FAILED'
  } finally {
    await vite?.close()
    await writeFile(resolve(output,'concurrent.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  }
  assert.equal(report.status,'PASS','Inspect concurrent.json at '+report.stage)
}

async function singlePrincipal() {
  const fixture={handle,admin:handle.client,connect}
  const human=await createAdministrativeHumanFixture(fixture,{principalId:old.principalId})
  const actor={...human.actor,principalId:human.principalId}
  await migrate(loginMigrations)
  const binding={...runtimeRecord,status:'READY',createdAt:new Date().toISOString(),sourceRevision:revision,
    database:{host:handle.host,port:handle.port,databaseName:handle.databaseName},targetClass:handle.targetClass,
    principalId:old.principalId,employeeId:old.employeeId,identityIssuer:old.identityIssuer,identitySubject:old.identitySubject,actor,
    backup:{dumpSha256:manifest.dumpSha256,globalsSha256:manifest.globalsSha256,onlyGlobalsAdjustment:'omit CREATE ROLE postgres because initdb already creates it'},
  }
  await compareCurrentGovernance(handle,binding,resolve(output,'comparison.json'),{install:true})
  if(mode==='growth')await measureGrowth(handle,binding,resolve(output,'growth.json'),20)
  if(mode==='direct'||mode==='platform'){
    const file=resolve(output,'binding.json')
    await writeFile(file,JSON.stringify(binding),{flag:'wx'})
    try {
      const child=spawn(process.execPath,['scripts/test-dev057-login-performance.ts','--phase','after',
        '--entry',mode,'--label',mode,'--tabs','--sequence',Number(minutes)?'cold':'cold,warm',
        '--run-http','--source-ref',revision,'--binding',file,'--output',output,'--platform-root',platform,
        '--soak-minutes',minutes],{stdio:'inherit',windowsHide:true})
      assert.equal(await new Promise((done,fail)=>{child.once('error',fail);child.once('exit',done)}),0)
    } finally { await unlink(file) }
  }
}

// The earlier point-only growth fixture changed a published policy in place,
// which (correctly) invalidates its audit hash. For real pages append a fresh
// synthetic publication to *every* group, preserving all preexisting evidence.
async function publicationFixture() {
  const {createServer}=await import('vite')
  const server=await createServer({configFile:false,server:{middlewareMode:true,watch:null,hmr:false},
    appType:'custom',optimizeDeps:{noDiscovery:true,include:[]}})
  try {
    const {appendGovernanceAudit}=await server.ssrLoadModule('/server/orgmasterGovernanceStore.ts')
    const {GOVERNANCE_PUBLICATION_HASH_FORMAT,publicationSnapshotHash}=await server.ssrLoadModule('/src/governance/commands.ts')
    const {storedGovernanceCatalogs}=await server.ssrLoadModule('/server/governanceReduction.ts')
    return (document,publication)=>{
      const {kind,policy,externalRoleCatalogs,organizationSnapshot,effectState}=publication
      const snapshotHash=publicationSnapshotHash({kind,policy,externalRoleCatalogs,organizationSnapshot,effectState})
      const principalId='principal-workload:dev057-isolated-fixture',reason='DEV057 synthetic capacity measurement'
      const id='assignment-policy-dev057-capacity',now='2026-12-13T00:00:00.000Z'
      assert.ok(!document.publishedVersions.some(v=>v.id===id))
      const version={...publication,id,versionNumber:document.publishedVersions.length+1,publishedAt:now,
        publishedByPrincipalId:principalId,publishReason:reason,hashFormat:GOVERNANCE_PUBLICATION_HASH_FORMAT,snapshotHash}
      const next=appendGovernanceAudit({...document,activePolicyVersionId:id,
        publishedVersions:[...document.publishedVersions,version],draft:{...document.draft,basePolicyVersionId:id,updatedAt:now}},
        {commandId:'dev057-isolated-capacity',type:'PUBLISH_ASSIGNMENTS',reason},{principalId},
        {action:'PUBLISH_ASSIGNMENTS',entityType:'assignmentVersion',entityId:id,beforeHash:null,afterHash:snapshotHash,
          auditEventId:'dev057-isolated-capacity-audit'},now)
      assert.ok(storedGovernanceCatalogs(next),'Synthetic publication must pass the original provenance check')
      return next
    }
  }finally{await server.close()}
}

// Three databases on one disposable server. No shared seed database, external
// target URL, owner credentials or parallel Postgres processes are accepted.
async function runMatrix(restore) {
  assert.equal(handle.targetClass,'task-owned-local')
  assert.equal(handle.host,'127.0.0.1')
  assert.match(handle.serverVersion,/^18\./)
  const report={mode,sourceRevision:revision,node:process.version,postgres:handle.serverVersion,
    dumpSha256:manifest.dumpSha256,globalsSha256:manifest.globalsSha256,groups:[],inputs:{},status:'BLOCKED'}
  const sources=async()=>Object.fromEntries(await Promise.all([
    'scripts/test-dev057-current-governance.mjs','scripts/test-dev057-health.mjs','scripts/test-dev057-login-performance.ts',
    'scripts/lib/dev057-login-performance.config.mts','scripts/lib/dev057-journey-plan.mts',
  ].map(async path=>[path,digest(await readFile(path))])))
  const platformSource=async()=>{
    const backupRevision=gitAt(platform,'rev-parse','HEAD')
    if(mode==='profile')return {backupRevision}
    assert.equal(gitAt(sourceRoot,'status','--porcelain'),'','Platform candidate has uncommitted changes')
    return {backupRevision,sourceRoot,revision:gitAt(sourceRoot,'rev-parse','HEAD'),
      brokerSha256:digest(await readFile(resolve(sourceRoot,broker))),
      portalServiceSha256:digest(await readFile(resolve(sourceRoot,'src/lib/portal/portal-service.ts')))}
  }
  try {
    report.platform=await platformSource()
    report.inputs=await sources()
    const publish=await publicationFixture()
    for(const group of ['base','history','users']){
      report.stage=group
      const database=group==='base'?handle.databaseName:'dev014_'+randomBytes(10).toString('hex')
      assert.match(database,/^dev014_[a-f0-9]{20}$/)
      let client=handle.client
      if(group!=='base'){
        await handle.client.query('CREATE DATABASE "'+database+'" TEMPLATE template0')
        restore(database)
        client=new pg.Client({host:handle.host,port:handle.port,database,user:'postgres',ssl:false,statement_timeout:30000,lock_timeout:5000})
        await client.connect()
      }
      try{
        const installed=await migrate(mode==='profile'?through116:currentMigrations,client)
        if(mode==='profile')for(const name of [currentRead,assembly,identity,directoryReuse,loginInputs])installed[name]=digest((await readFile('db/migrations/'+name+'.sql','utf8')).replaceAll('\r\n','\n'))
        report.migrations??=installed
        assert.deepEqual(installed,report.migrations)
        const row=await prepareJourneyGroup(handle,client,database,group,old,publish,mode==='profile'?async()=>{
          const connect=async user=>{
            const runtime=new pg.Client({host:handle.host,port:handle.port,database,user,ssl:false,statement_timeout:30000})
            await runtime.connect()
            clients.push(runtime)
            return runtime
          }
          const human=await createAdministrativeHumanFixture({handle,admin:client,connect},{principalId:old.principalId})
          return {...human.actor,principalId:human.principalId}
        }:null)
        report.groups.push(row)
        assert.deepEqual(row.hashes,report.groups[0].hashes,'Effective login identity and administration must remain identical')
        console.log('DEV057_GROUP',group,row.history,row.owners,row.employees,row.governanceBytes,row.loginBytes)
      }finally{if(client!==handle.client)await client.end()}
    }
    report.stage='ready'
    report.status='READY'
    if(mode!=='profile') {
      const file=resolve(output,'binding.json')
      const binding={...runtimeRecord,status:'READY',targetClass:handle.targetClass,sourceRevision:revision,
        database:{host:handle.host,port:handle.port,databaseName:handle.databaseName},
        principalId:old.principalId,employeeId:old.employeeId,identityIssuer:old.identityIssuer,identitySubject:old.identitySubject,
        backup:{dumpSha256:manifest.dumpSha256,globalsSha256:manifest.globalsSha256},groups:report.groups,mode}
      await writeFile(file,JSON.stringify(binding),{flag:'wx'})
      try {
        const child=spawn(process.execPath,['scripts/test-dev057-login-performance.ts','--phase','after',
          '--entry','platform','--label',mode,'--tabs','--run-http','--source-ref',revision,'--binding',file,
          '--output',output,'--platform-root',sourceRoot,'--matrix'],{stdio:'inherit',windowsHide:true})
        report.childExit=await new Promise((done,fail)=>{child.once('error',fail);child.once('exit',done)})
        assert.equal(report.childExit,0,'Inspect matrix results')
      } finally {await unlink(file)}
    }
    assert.deepEqual(await platformSource(),report.platform)
    assert.deepEqual(await sources(),report.inputs)
    assert.equal(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),revision)
    if(mode==='journeys')assert.equal(execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim(),'')
    report.status='PASS'
  }catch(error){
    report.failure=error.code??error.name
    if(report.status==='READY')report.status='FAILED'
    throw error
  }finally{
    await writeFile(resolve(output,'groups.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'})
  }
}
