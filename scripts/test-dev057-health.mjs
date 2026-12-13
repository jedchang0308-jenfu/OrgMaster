import {compareCurrentGovernance,measureGrowth} from './test-dev057-current-governance.mjs'
import assert from 'node:assert/strict'
import {spawn} from 'node:child_process'
import {mkdir,readFile,writeFile,unlink} from 'node:fs/promises'
import {resolve} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {createDisposablePostgresManager} from './lib/dev014-disposable-postgres.mjs'
import {resolvePostgresBin} from './lib/dev047-postgres-qc-contract.mjs'
import {createAdministrativeHumanFixture} from './lib/dev070-administration-postgres-fixture.mjs'
import pg from 'pg'
const [platformPath,mode='compare',minutes='0']=process.argv.slice(2)
assert.ok(platformPath && ['compare','growth','direct','platform'].includes(mode))
assert.ok(/^\d+$/.test(minutes) && Number(minutes)<=4320)
assert.ok(!process.env.K_SERVICE && !process.env.K_REVISION)
const root=process.cwd(),output=resolve(root,'output/dev057-login-performance/health-'+Date.now())
const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()
if(Number(minutes)) assert.equal(execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim(),'')
console.log('DEV057_HEALTH',revision,output)
await mkdir(output,{recursive:true})
const platform=resolve(platformPath)
const manifest=JSON.parse(await readFile(platform+'/output/dev-015/target-login/final-pg-backup.json','utf8'))
const old=JSON.parse(await readFile(platform+'/output/dev-015/target-login/binding.json','utf8'))
const digest=b=>createHash('sha256').update(b).digest('hex')
const dump=resolve(platform,manifest.dump),globals=await readFile(resolve(platform,manifest.globals))
if(digest(await readFile(dump))!==manifest.dumpSha256||digest(globals)!==manifest.globalsSha256)throw Error('BACKUP_HASH_MISMATCH')
assert.equal(manifest.dumpSha256,'129005d41608985db18176d0178ff54bd43f833926e4002c5e14e8ea9f56b5f1')
assert.equal(manifest.globalsSha256,'ab40806d2e2b5efc8e1097f773ae7589b55deaf434205398cb1c738b08c71fd8')
const globalsText=globals.toString('utf8')
if((globalsText.match(/^CREATE ROLE postgres;$/gm)??[]).length!==1)throw Error('EXPECTED_BOOTSTRAP_POSTGRES_ROLE')
const appliedGlobals=globalsText.replace(/^CREATE ROLE postgres;\r?\n/m,'')
const globalsFile=resolve(output,'restore-globals.sql')
await writeFile(globalsFile,appliedGlobals)
const manager=createDisposablePostgresManager({maxConnections:24})
const handle=await manager.startDisposablePostgres({purpose:'DEV-057 login same-data restored isolation'})
const clients=[]
const connect=async user=>{const c=new pg.Client({host:handle.host,port:handle.port,database:handle.databaseName,user,ssl:false,statement_timeout:30000,lock_timeout:5000});await c.connect();clients.push(c);return c}
const runtimeRecord={taskRoot:handle.taskRoot,dataRoot:handle.dataRoot,process:handle.process,port:handle.port,fixturePid:process.pid}
await writeFile(resolve(output,'runtime.json'),JSON.stringify(runtimeRecord,null,2)+'\n')

try {
  const bin=resolvePostgresBin().bin,args=['-h',handle.host,'-p',String(handle.port),'-U','postgres','-d',handle.databaseName]
  execFileSync(resolve(bin,'psql.exe'),[...args,'-v','ON_ERROR_STOP=1','-f',globalsFile],{windowsHide:true,stdio:'pipe'})
  await unlink(globalsFile)
  console.log('DEV057_BACKUP_HASH_VERIFIED_RESTORE_BEGIN')
  execFileSync(resolve(bin,'pg_restore.exe'),[...args,'--exit-on-error',dump],{windowsHide:true,stdio:'pipe'})
  const fixture={handle,admin:handle.client,connect}
  const human=await createAdministrativeHumanFixture(fixture,{principalId:old.principalId})
  const actor={...human.actor,principalId:human.principalId}
  for(const name of ['111_dev057_scoped_session_principal','112_dev057_directory_orgmaster_qualification','113_dev057_login_statement_reuse','114_dev057_directory_login_inputs']) await handle.client.query((await readFile('db/migrations/'+name+'.sql','utf8')).replaceAll('\r\n','\n'));await handle.client.query('ANALYZE')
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
} finally {
  await Promise.allSettled(clients.map(c=>c.end()))
  const cleanup=await handle.cleanup()
  await writeFile(resolve(output,'cleanup.json'),JSON.stringify(cleanup,null,2)+'\n')
  console.log('DEV057_RESTORED_FIXTURE_CLEANED '+JSON.stringify(cleanup))
}
